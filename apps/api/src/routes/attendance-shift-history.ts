import { assertNoSiteAssistance } from '../lib/employee-site-assistance.js'
import { createHash, randomUUID } from 'node:crypto'
import { Router, type Request } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import type { Pool, PoolConnection } from 'mysql2/promise'
import { z, ZodError } from 'zod'
import { env } from '../config.js'
import { pool } from '../db.js'
import { resolveAttendanceCalendarDay } from '../lib/attendance-calendar.js'
import { isoWeekday, parseWorkDays } from '../lib/attendance-classification-policy.js'
import {
  historicalShiftAssignmentApplyInput,
  historicalShiftAssignmentPreviewInput,
  jakartaBusinessDate,
  nextDate,
  planHistoricalShiftTimeline,
  shiftAssignmentBatchInput,
  type ShiftAssignmentTimelineItem,
  type ShiftAssignmentTimelineSegment,
} from '../lib/attendance-shift-policy.js'
import {
  recommendShiftAssignment,
  shiftAssignmentPlanApplyInput,
  shiftAssignmentPlanPreviewInput,
  type ShiftAssignmentPlanItemInput,
  type ShiftPlanHistory,
  type ShiftPlanShift,
} from '../lib/shift-assignment-plan.js'
import { writeAudit } from '../lib/audit.js'
import { ApiError } from '../lib/errors.js'
import {
  requirePermission,
  type AuthContext,
} from '../middleware/authenticate.js'

type Executor = Pool | PoolConnection
type HistoryInput = {
  employeeUid: string
  shiftUid: string
  effectiveFrom: string
  effectiveTo: string | null
  workDays: number[]
}

type HistoryContext = {
  employee: RowDataPacket
  shift: RowDataPacket
  existing: ShiftAssignmentTimelineItem[]
  timeline: ShiftAssignmentTimelineSegment[]
  affectedIds: number[]
  impact: Record<string, number>
  affectedSiteIds: number[]
  reconciliationTo: string
  blockers: string[]
  warnings: string[]
}

type ApplyStage =
  | 'memeriksa data terbaru'
  | 'menyusun ulang periode penugasan'
  | 'menyesuaikan data Attendance'
  | 'menandai finalisasi untuk diulang'
  | 'mencatat histori perubahan'
  | 'menyimpan perubahan'

function historicalCorrectionError(error: unknown, stage: ApplyStage) {
  if (error instanceof ApiError || error instanceof ZodError) return error

  const databaseError = error as {
    code?: string
    errno?: number
    sqlState?: string
  }
  process.stderr.write(`${JSON.stringify({
    scope: 'attendance-shift-history',
    message: 'Koreksi gagal.',
    stage,
    code: databaseError.code ?? 'UNKNOWN',
    errno: databaseError.errno ?? null,
    sqlState: databaseError.sqlState ?? null,
  })}\n`)

  if (
    databaseError.code === 'ER_LOCK_DEADLOCK' ||
    databaseError.code === 'ER_LOCK_WAIT_TIMEOUT'
  ) {
    return new ApiError(
      409,
      'Data Attendance sedang diproses oleh layanan lain. Tidak ada perubahan yang disimpan; tunggu sebentar lalu coba lagi.'
    )
  }
  if (databaseError.code?.startsWith('ER_ROW_IS_REFERENCED')) {
    return new ApiError(
      409,
      'Penugasan lama masih digunakan data Attendance terkait sehingga belum dapat diganti. Tidak ada perubahan yang disimpan.'
    )
  }

  return new ApiError(
    500,
    `Koreksi shift gagal saat ${stage}. Tidak ada perubahan yang disimpan. Silakan coba lagi atau hubungi Administrator jika berulang.`
  )
}

function enforceSite(auth: AuthContext, site: string) {
  if (!auth.roles.includes('SUPER_ADMIN') && !auth.siteAccess.includes(site)) {
    throw new ApiError(403, 'Akses site ditolak.')
  }
}

function enumerateDates(from: string, to: string) {
  const result: string[] = []
  const cursor = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (cursor <= end) {
    result.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return result
}

function overlaps(a: ShiftAssignmentTimelineSegment, b: ShiftAssignmentTimelineSegment) {
  return (a.effectiveTo ?? '9999-12-31') >= b.effectiveFrom
}

function isSafeOneDayShiftRealign(
  existing: ShiftAssignmentTimelineItem[],
  input: HistoryInput
) {
  if (input.effectiveTo !== null) return false
  const future = existing.filter(
    (item) => item.effectiveFrom > input.effectiveFrom
  )
  if (future.length !== 1) return false
  const candidate = future[0]
  return (
    candidate.effectiveFrom === nextDate(input.effectiveFrom) &&
    candidate.effectiveTo === null &&
    candidate.shiftUid === input.shiftUid &&
    candidate.workDays.length === input.workDays.length &&
    candidate.workDays.every((day, index) => day === input.workDays[index])
  )
}

async function loadHistoryContext(
  executor: Executor,
  input: HistoryInput,
  auth: AuthContext,
  lock: boolean,
  allowFuture = false
): Promise<HistoryContext> {
  const lockSql = lock ? ' FOR UPDATE' : ''
  const [employeeRows] = await executor.query<RowDataPacket[]>(
    `SELECT e.id,e.uid,e.employee_number employeeNumber,e.full_name fullName
       FROM employees e WHERE e.uid=?${lockSql}`,
    [input.employeeUid]
  )
  const employee = employeeRows[0]
  if (!employee) throw new ApiError(404, 'Karyawan tidak ditemukan.')
  if (lock) await assertNoSiteAssistance(executor as PoolConnection, Number(employee.id), input.effectiveFrom, input.effectiveTo)

  const [shiftRows] = await executor.query<RowDataPacket[]>(
    `SELECT sh.id,sh.uid,sh.name,sh.site_id siteId,sh.start_time startTime,
            sh.end_time endTime,sh.crosses_midnight crossesMidnight,
            sh.late_tolerance_minutes lateToleranceMinutes,
            sh.early_leave_tolerance_minutes earlyLeaveToleranceMinutes,
            sh.is_active isActive,s.code site,s.name siteName
       FROM shifts sh JOIN sites s ON s.id=sh.site_id
      WHERE sh.uid=?${lockSql}`,
    [input.shiftUid]
  )
  const shift = shiftRows[0]
  if (!shift) throw new ApiError(404, 'Shift tidak ditemukan.')
  enforceSite(auth, String(shift.site))

  const blockers: string[] = []
  const warnings: string[] = []
  const today = jakartaBusinessDate()
  const reconciliationTo =
    input.effectiveTo ??
    (allowFuture && input.effectiveFrom > today ? input.effectiveFrom : today)
  if (input.effectiveFrom < env.ATTENDANCE_GO_LIVE_DATE) {
    blockers.push(`Tanggal mulai paling awal ${env.ATTENDANCE_GO_LIVE_DATE}.`)
  }
  if (
    !allowFuture &&
    (input.effectiveFrom > today ||
      (input.effectiveTo && input.effectiveTo > today))
  ) {
    blockers.push('Koreksi historis tidak boleh melewati hari ini.')
  }
  if (Number(shift.isActive) !== 1) blockers.push('Shift tujuan sudah nonaktif.')

  const [employmentRows] = await executor.query<RowDataPacket[]>(
    `SELECT eh.id,eh.site_id siteId,es.code status,et.code employeeType,
            es.allows_attendance allowsAttendance,
            DATE_FORMAT(eh.effective_from,'%Y-%m-%d') effectiveFrom,
            DATE_FORMAT(eh.effective_to,'%Y-%m-%d') effectiveTo
       FROM employee_employment_histories eh
       JOIN employee_statuses es ON es.id=eh.employee_status_id
       JOIN employee_types et ON et.id=eh.employee_type_id
      WHERE eh.employee_id=? AND eh.effective_from<=?
        AND (eh.effective_to IS NULL OR eh.effective_to>=?)
      ORDER BY eh.effective_from,eh.id${lockSql}`,
    [employee.id, reconciliationTo, input.effectiveFrom]
  )
  for (const date of enumerateDates(input.effectiveFrom, reconciliationTo)) {
    const matches = employmentRows.filter(
      (row) =>
        String(row.effectiveFrom) <= date &&
        (!row.effectiveTo || String(row.effectiveTo) >= date)
    )
    if (
      matches.length !== 1 ||
      !['BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING'].includes(String(matches[0].employeeType)) ||
      matches[0].status !== 'ACTIVE' ||
      Number(matches[0].allowsAttendance) !== 1 ||
      Number(matches[0].siteId) !== Number(shift.siteId)
    ) {
      blockers.push(
        'Pada sebagian tanggal yang dipilih, karyawan tidak tercatat aktif di site shift ini. Sesuaikan rentang tanggal atau pilih shift dari site yang sesuai.'
      )
      break
    }
  }
  if (
    input.effectiveTo === null &&
    !employmentRows.some(
      (row) =>
        !row.effectiveTo &&
        String(row.effectiveFrom) <= today &&
        row.status === 'ACTIVE' &&
        Number(row.allowsAttendance) === 1 &&
        Number(row.siteId) === Number(shift.siteId)
    )
  ) {
    blockers.push(
      'Penugasan tidak bisa berlaku seterusnya karena masa kerja karyawan di site shift ini memiliki tanggal akhir. Batasi tanggal penugasan atau pilih shift dari site karyawan saat ini.'
    )
  }

  const [assignmentRows] = await executor.query<RowDataPacket[]>(
    `SELECT esa.id,esa.uid,esa.shift_id shiftId,sh.uid shiftUid,sh.name shiftName,
            DATE_FORMAT(esa.effective_from,'%Y-%m-%d') effectiveFrom,
            DATE_FORMAT(esa.effective_to,'%Y-%m-%d') effectiveTo,
            esa.work_days_json workDays
       FROM employee_shift_assignments esa
       JOIN shifts sh ON sh.id=esa.shift_id
      WHERE esa.employee_id=?
      ORDER BY esa.effective_from,esa.id${lockSql}`,
    [employee.id]
  )
  const existing: ShiftAssignmentTimelineItem[] = assignmentRows.map((row) => ({
    id: Number(row.id),
    uid: String(row.uid),
    shiftId: Number(row.shiftId),
    shiftUid: String(row.shiftUid),
    shiftName: String(row.shiftName),
    effectiveFrom: String(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? String(row.effectiveTo) : null,
    workDays: parseWorkDays(row.workDays),
  }))
  if (
    input.effectiveTo === null &&
    existing.some((item) => item.effectiveFrom > input.effectiveFrom) &&
    !isSafeOneDayShiftRealign(existing, input)
  ) {
    blockers.push(
      'Penugasan hanya dapat dibuat seterusnya pada periode paling akhir. Masih ada penugasan Shift setelah tanggal mulai koreksi.'
    )
  }

  if (input.effectiveTo === null) {
    const [scheduledMutationRows] = await executor.query<RowDataPacket[]>(
      `SELECT id FROM scheduled_employee_mutations
        WHERE employee_id=? AND status IN ('SCHEDULED','FAILED')
        ORDER BY effective_from,id LIMIT 1${lockSql}`,
      [employee.id]
    )
    if (scheduledMutationRows[0]) {
      blockers.push(
        'Penugasan belum dapat dibuat seterusnya karena karyawan masih memiliki mutasi terjadwal yang belum diselesaikan.'
      )
    }
    const [scheduledStatusRows] = await executor.query<RowDataPacket[]>(
      `SELECT id FROM scheduled_employee_status_changes
        WHERE employee_id=? AND status IN ('SCHEDULED','FAILED')
        ORDER BY effective_date,id LIMIT 1${lockSql}`,
      [employee.id]
    )
    if (scheduledStatusRows[0]) {
      blockers.push(
        'Penugasan belum dapat dibuat seterusnya karena karyawan masih memiliki perubahan status kerja terjadwal yang belum diselesaikan.'
      )
    }
  }
  const plan = planHistoricalShiftTimeline({
    existing,
    replacement: {
      shiftId: Number(shift.id),
      shiftUid: String(shift.uid),
      shiftName: String(shift.name),
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      workDays: input.workDays,
    },
  })
  for (let index = 1; index < plan.segments.length; index += 1) {
    if (overlaps(plan.segments[index - 1], plan.segments[index])) {
      blockers.push('Timeline assignment legacy masih bertumpang-tindih di luar rentang koreksi.')
      break
    }
  }

  const [attendanceSiteRows] = await executor.query<RowDataPacket[]>(
    `SELECT ar.id,ar.site_id siteId,s.code site
       FROM attendance_records ar
       JOIN sites s ON s.id=ar.site_id
      WHERE ar.employee_id=? AND ar.business_date BETWEEN ? AND ?${lockSql}`,
    [employee.id, input.effectiveFrom, reconciliationTo]
  )
  for (const row of attendanceSiteRows) enforceSite(auth, String(row.site))
  const affectedSiteIds = [
    ...new Set([
      Number(shift.siteId),
      ...attendanceSiteRows.map((row) => Number(row.siteId)),
    ]),
  ]
  const affectedSitePlaceholders = affectedSiteIds.map(() => '?').join(',')

  const [impactRows] = await executor.query<RowDataPacket[]>(
    `SELECT
       (SELECT COUNT(*) FROM attendance_records ar
         WHERE ar.employee_id=? AND ar.business_date BETWEEN ? AND ?) attendanceRecords,
       (SELECT COUNT(*) FROM attendance_scan_events ase
         WHERE ase.employee_id=? AND DATE(ase.scanned_at) BETWEEN ? AND ?
           AND ase.result_status='SUCCESS') rawScans,
       (SELECT COUNT(*) FROM attendance_classification_details acd
         JOIN attendance_classification_requests acr ON acr.id=acd.request_id
         WHERE acd.employee_id=? AND acd.business_date BETWEEN ? AND ?
           AND acr.approval_status='APPROVED') approvedClassifications,
       (SELECT COUNT(*) FROM attendance_corrections ac
         JOIN attendance_records ar ON ar.id=ac.attendance_record_id
         WHERE ar.employee_id=? AND ar.business_date BETWEEN ? AND ?
           AND ac.approval_status='APPROVED') approvedCorrections,
       (SELECT COUNT(*) FROM production_transactions pt
         WHERE pt.employee_id=? AND pt.business_date BETWEEN ? AND ?
           AND pt.status='POSTED') postedProduction,
       (SELECT COUNT(*) FROM payroll_periods pp
         WHERE pp.site_id IN (${affectedSitePlaceholders})
           AND pp.period_start<=? AND pp.period_end>=?
           AND pp.status IN ('CALCULATED','APPROVED','CLOSED')) lockedPayrollPeriods,
       (SELECT COUNT(*) FROM payroll_attendance_summaries pas
         JOIN payroll_employee_results per ON per.id=pas.payroll_employee_result_id
         JOIN payroll_periods pp ON pp.id=per.payroll_period_id
        WHERE per.employee_id=?
          AND pp.site_id IN (${affectedSitePlaceholders})
          AND pp.period_start<=? AND pp.period_end>=?) payrollAttendanceSnapshots,
       (SELECT COUNT(*) FROM attendance_daily_finalization_runs afr
         WHERE afr.site_id IN (${affectedSitePlaceholders})
           AND afr.business_date BETWEEN ? AND ?
           AND afr.status='RUNNING') runningFinalizations,
       (SELECT COUNT(DISTINCT afr.site_id,afr.business_date)
          FROM attendance_daily_finalization_runs afr
         WHERE afr.site_id IN (${affectedSitePlaceholders})
           AND afr.business_date BETWEEN ? AND ?) finalizationsToInvalidate`,
    [
      employee.id, input.effectiveFrom, reconciliationTo,
      employee.id, input.effectiveFrom, reconciliationTo,
      employee.id, input.effectiveFrom, reconciliationTo,
      employee.id, input.effectiveFrom, reconciliationTo,
      employee.id, input.effectiveFrom, reconciliationTo,
      ...affectedSiteIds, reconciliationTo, input.effectiveFrom,
      employee.id, ...affectedSiteIds, reconciliationTo, input.effectiveFrom,
      ...affectedSiteIds, input.effectiveFrom, reconciliationTo,
      ...affectedSiteIds, input.effectiveFrom, reconciliationTo,
    ]
  )
  const rawImpact = impactRows[0]
  const impact = Object.fromEntries(
    Object.entries(rawImpact).map(([key, value]) => [key, Number(value ?? 0)])
  )
  if (lock) {
    const [productionLocks] = await executor.query<RowDataPacket[]>(
      `SELECT id FROM production_transactions
        WHERE employee_id=? AND business_date BETWEEN ? AND ?
          AND status='POSTED' FOR UPDATE`,
      [employee.id, input.effectiveFrom, reconciliationTo]
    )
    const [payrollLocks] = await executor.query<RowDataPacket[]>(
      `SELECT id FROM payroll_periods
        WHERE site_id IN (${affectedSitePlaceholders})
          AND period_start<=? AND period_end>=?
          AND status IN ('CALCULATED','APPROVED','CLOSED') FOR UPDATE`,
      [...affectedSiteIds, reconciliationTo, input.effectiveFrom]
    )
    const [payrollSnapshotLocks] = await executor.query<RowDataPacket[]>(
      `SELECT pas.id
         FROM payroll_attendance_summaries pas
         JOIN payroll_employee_results per ON per.id=pas.payroll_employee_result_id
         JOIN payroll_periods pp ON pp.id=per.payroll_period_id
        WHERE per.employee_id=?
          AND pp.site_id IN (${affectedSitePlaceholders})
          AND pp.period_start<=? AND pp.period_end>=?
        FOR UPDATE`,
      [employee.id, ...affectedSiteIds, reconciliationTo, input.effectiveFrom]
    )
    const [finalizationLocks] = await executor.query<RowDataPacket[]>(
      `SELECT id,status FROM attendance_daily_finalization_runs
        WHERE site_id IN (${affectedSitePlaceholders})
          AND business_date BETWEEN ? AND ? FOR UPDATE`,
      [...affectedSiteIds, input.effectiveFrom, reconciliationTo]
    )
    impact.postedProduction = productionLocks.length
    impact.lockedPayrollPeriods = payrollLocks.length
    impact.payrollAttendanceSnapshots = payrollSnapshotLocks.length
    impact.runningFinalizations = finalizationLocks.filter(
      (row) => row.status === 'RUNNING'
    ).length
  }
  if (impact.postedProduction > 0) {
    blockers.push('Rentang sudah dipakai setoran produksi POSTED.')
  }
  if (impact.lockedPayrollPeriods > 0) {
    blockers.push('Rentang menyentuh payroll yang sudah dihitung, disetujui, atau ditutup.')
  }
  if (impact.payrollAttendanceSnapshots > 0) {
    blockers.push('Attendance sudah tersimpan dalam snapshot payroll dan tidak dapat dikoreksi.')
  }
  if (impact.runningFinalizations > 0) {
    blockers.push('Finalisasi Attendance sedang berjalan pada rentang ini.')
  }
  if (impact.rawScans > 0) warnings.push('Jam scan mentah akan dipertahankan.')
  if (impact.approvedClassifications > 0) {
    warnings.push('Klasifikasi yang sudah disetujui akan dipertahankan.')
  }
  if (impact.approvedCorrections > 0) {
    warnings.push('Koreksi Attendance yang sudah disetujui akan dipertahankan.')
  }
  return {
    employee,
    shift,
    existing,
    timeline: plan.segments,
    affectedIds: plan.affectedIds,
    impact,
    affectedSiteIds,
    reconciliationTo,
    blockers: [...new Set(blockers)],
    warnings,
  }
}

function responseForContext(context: HistoryContext, input: HistoryInput) {
  return {
    employee: {
      uid: String(context.employee.uid),
      employeeNumber: String(context.employee.employeeNumber),
      fullName: String(context.employee.fullName),
      site: String(context.shift.site),
    },
    replacement: {
      shiftUid: String(context.shift.uid),
      shiftName: String(context.shift.name),
      site: String(context.shift.site),
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      workDays: input.workDays,
    },
    timeline: context.timeline.map(({ sourceId: _sourceId, shiftId: _shiftId, ...item }) => item),
    impact: {
      affectedAssignmentCount: context.affectedIds.length,
      attendanceRecordCount: context.impact.attendanceRecords,
      rawScanCount: context.impact.rawScans,
      approvedClassificationCount: context.impact.approvedClassifications,
      approvedCorrectionCount: context.impact.approvedCorrections,
      postedProductionCount: context.impact.postedProduction,
      lockedPayrollPeriodCount: context.impact.lockedPayrollPeriods,
      payrollAttendanceSnapshotCount: context.impact.payrollAttendanceSnapshots,
      runningFinalizationCount: context.impact.runningFinalizations,
      finalizationToInvalidateCount: context.impact.finalizationsToInvalidate,
    },
    impactThroughDate: context.reconciliationTo,
    blockers: context.blockers,
    warnings: context.warnings,
    canApply: context.blockers.length === 0,
  }
}

async function reconcileAttendance(
  conn: PoolConnection,
  input: HistoryInput,
  context: HistoryContext,
  replacementAssignmentId: number,
  actorId: number,
  preserveLinkedRecords = false
) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT ar.id,ar.attendance_status attendanceStatus,ar.clock_in_at clockInAt,
            ar.clock_out_at clockOutAt,ar.clock_in_source clockInSource,
            ar.clock_out_source clockOutSource,
            DATE_FORMAT(ar.business_date,'%Y-%m-%d') businessDate,
            EXISTS(SELECT 1 FROM attendance_scan_events ase
              WHERE ase.attendance_record_id=ar.id AND ase.result_status='SUCCESS') hasRawScan,
            EXISTS(SELECT 1 FROM attendance_corrections ac
              WHERE ac.attendance_record_id=ar.id) hasCorrection,
            EXISTS(SELECT 1 FROM attendance_classification_details acd
              WHERE acd.attendance_record_id=ar.id) hasClassification
            ${preserveLinkedRecords ? `,
            (EXISTS(SELECT 1 FROM attendance_scan_events scan
              WHERE scan.attendance_record_id=ar.id)
             OR EXISTS(SELECT 1 FROM production_transactions production
              WHERE production.attendance_record_id=ar.id)
             OR EXISTS(SELECT 1 FROM payroll_time_details payroll_time
              WHERE payroll_time.attendance_record_id=ar.id)
             OR EXISTS(SELECT 1 FROM payroll_monthly_daily_details payroll_daily
              WHERE payroll_daily.attendance_record_id=ar.id)) hasLinkedRecord` : ''}
       FROM attendance_records ar
      WHERE ar.employee_id=? AND ar.business_date BETWEEN ? AND ?
      FOR UPDATE`,
    [context.employee.id, input.effectiveFrom, context.reconciliationTo]
  )
  let reconciled = 0
  let removedSynthetic = 0
  for (const row of rows) {
    const businessDate = String(row.businessDate)
    const calendar = await resolveAttendanceCalendarDay({
      siteId: Number(context.shift.siteId),
      businessDate,
      scheduledByShift: input.workDays.includes(isoWeekday(businessDate)),
      executor: conn,
    })
    const synthetic =
      ['ABSENT', 'HOLIDAY'].includes(String(row.attendanceStatus)) &&
      !row.clockInAt &&
      !row.clockOutAt &&
      !row.clockInSource &&
      !row.clockOutSource &&
      Number(row.hasRawScan) === 0 &&
      Number(row.hasCorrection) === 0 &&
      Number(row.hasClassification) === 0
    if (synthetic && calendar.dayType === 'NON_WORKDAY' &&
        (!preserveLinkedRecords || Number(row.hasLinkedRecord) === 0)) {
      await conn.execute('DELETE FROM attendance_records WHERE id=?', [row.id])
      removedSynthetic += 1
      continue
    }
    const status = synthetic
      ? calendar.dayType === 'HOLIDAY'
        ? 'HOLIDAY'
        : 'ABSENT'
      : String(row.attendanceStatus)
    await conn.execute(
      `UPDATE attendance_records
          SET site_id=?,shift_id=?,attendance_status=?,calendar_day_type=?,
              calendar_reason_type=?,calendar_event_id=?,calendar_site_rule_id=?,
              late_minutes=CASE
                WHEN ?=0 OR clock_in_at IS NULL THEN 0
                WHEN TIMESTAMPDIFF(MINUTE,TIMESTAMP(business_date,?),clock_in_at)>?
                  THEN GREATEST(0,TIMESTAMPDIFF(MINUTE,TIMESTAMP(business_date,?),clock_in_at))
                ELSE 0 END,
              early_leave_minutes=CASE
                WHEN ?=0 OR clock_out_at IS NULL THEN 0
                WHEN TIMESTAMPDIFF(MINUTE,clock_out_at,
                  ${Number(context.shift.crossesMidnight) === 1 ? 'DATE_ADD(TIMESTAMP(business_date,?),INTERVAL 1 DAY)' : 'TIMESTAMP(business_date,?)'})>?
                  THEN GREATEST(0,TIMESTAMPDIFF(MINUTE,clock_out_at,
                    ${Number(context.shift.crossesMidnight) === 1 ? 'DATE_ADD(TIMESTAMP(business_date,?),INTERVAL 1 DAY)' : 'TIMESTAMP(business_date,?)'}))
                ELSE 0 END,
              worked_minutes=CASE WHEN clock_in_at IS NULL OR clock_out_at IS NULL
                THEN NULL ELSE GREATEST(0,TIMESTAMPDIFF(MINUTE,clock_in_at,clock_out_at)) END,
              updated_by=? WHERE id=?`,
      [
        context.shift.siteId,
        context.shift.id,
        status,
        calendar.dayType,
        calendar.reasonType,
        calendar.eventId,
        calendar.siteRuleId,
        calendar.dayType === 'WORKDAY' ? 1 : 0,
        context.shift.startTime,
        context.shift.lateToleranceMinutes,
        context.shift.startTime,
        calendar.dayType === 'WORKDAY' ? 1 : 0,
        context.shift.endTime,
        context.shift.earlyLeaveToleranceMinutes,
        context.shift.endTime,
        actorId,
        row.id,
      ]
    )
    reconciled += 1
  }
  await conn.execute(
    `UPDATE attendance_classification_details acd
        JOIN attendance_classification_requests acr ON acr.id=acd.request_id
        SET acd.shift_assignment_id=?,acd.updated_by=?
      WHERE acd.employee_id=? AND acd.business_date BETWEEN ? AND ?
        AND acr.approval_status='APPROVED'`,
    [replacementAssignmentId, actorId, context.employee.id, input.effectiveFrom, context.reconciliationTo]
  )
  return { reconciled, removedSynthetic }
}

type ShiftPlanEmployeeRow = RowDataPacket & {
  id: number
  uid: string
  employeeNumber: string
  fullName: string
  employeeType: string
  employeeStatus: string
  allowsAttendance: number
  siteId: number
  site: string
  historyEffectiveFrom: string
  historyChangeType: string
  activeContractStart?: string
  isRenewal: number
  productionModule?: string
  productionSection?: string
}

type ShiftPlanBase = {
  employees: ShiftPlanEmployeeRow[]
  shifts: Array<
    ShiftPlanShift & {
      site: string
      startTime: string
      endTime: string
    }
  >
  historyByEmployee: Map<number, ShiftPlanHistory[]>
}

async function loadShiftPlanBase(
  executor: Executor,
  employeeUids: string[],
  auth: AuthContext,
  lock: boolean
): Promise<ShiftPlanBase> {
  const placeholders = employeeUids.map(() => '?').join(',')
  const lockSql = lock ? ' FOR UPDATE' : ''
  const today = jakartaBusinessDate()
  const [employees] = await executor.query<ShiftPlanEmployeeRow[]>(
    `SELECT e.id,e.uid,e.employee_number employeeNumber,e.full_name fullName,
            et.code employeeType,es.code employeeStatus,
            es.allows_attendance allowsAttendance,s.id siteId,s.code site,
            pm.name productionModule,ps.name productionSection,
            DATE_FORMAT(history.effective_from,'%Y-%m-%d') historyEffectiveFrom,
            history.change_type historyChangeType,
            DATE_FORMAT(active_contract.start_date,'%Y-%m-%d') activeContractStart,
            EXISTS(
              SELECT 1 FROM audit_logs renewal_audit
               WHERE renewal_audit.table_name='employee_contracts'
                 AND renewal_audit.record_id=active_contract.id
                 AND renewal_audit.action='CREATE'
                 AND JSON_EXTRACT(
                   renewal_audit.after_data,'$.renewalSourceContractUid'
                 ) IS NOT NULL
            ) isRenewal
       FROM employees e
       JOIN employee_types et ON et.id=e.employee_type_id
       JOIN employee_statuses es ON es.id=e.employee_status_id
       JOIN sites s ON s.id=e.current_site_id
       JOIN employee_employment_histories history
         ON history.id=(
           SELECT current_history.id
             FROM employee_employment_histories current_history
            WHERE current_history.employee_id=e.id
              AND current_history.effective_to IS NULL
            ORDER BY current_history.effective_from DESC,current_history.id DESC
            LIMIT 1
         )
       LEFT JOIN production_module_sections pms
         ON pms.id=e.current_production_module_section_id
       LEFT JOIN production_modules pm ON pm.id=pms.production_module_id
       LEFT JOIN production_sections ps ON ps.id=pms.production_section_id
       LEFT JOIN employee_contracts active_contract
         ON active_contract.id=(
           SELECT current_contract.id
             FROM employee_contracts current_contract
            WHERE current_contract.employee_id=e.id
              AND current_contract.status='ACTIVE'
              AND current_contract.start_date<=?
              AND (
                current_contract.end_date IS NULL
                OR current_contract.end_date>=?
              )
            ORDER BY current_contract.start_date DESC,current_contract.id DESC
            LIMIT 1
         )
      WHERE e.uid IN (${placeholders})
      ORDER BY e.id${lockSql}`,
    [today, today, ...employeeUids]
  )
  if (employees.length !== employeeUids.length) {
    throw new ApiError(
      422,
      'Satu atau lebih karyawan tidak ditemukan atau tidak memiliki histori kerja aktif.'
    )
  }
  for (const employee of employees) enforceSite(auth, String(employee.site))

  const siteIds = [...new Set(employees.map((employee) => Number(employee.siteId)))]
  const [shiftRows] = await executor.query<RowDataPacket[]>(
    `SELECT shift.id,shift.uid,shift.site_id siteId,shift.code,shift.name,
            TIME_FORMAT(shift.start_time,'%H:%i') startTime,
            TIME_FORMAT(shift.end_time,'%H:%i') endTime,site.code site
       FROM shifts shift
       JOIN sites site ON site.id=shift.site_id
      WHERE shift.is_active=1
        AND shift.site_id IN (${siteIds.map(() => '?').join(',')})
      ORDER BY site.code,shift.name,shift.id${lockSql}`,
    siteIds
  )
  const shifts = shiftRows.map((row) => ({
    id: Number(row.id),
    uid: String(row.uid),
    siteId: Number(row.siteId),
    site: String(row.site),
    code: String(row.code),
    name: String(row.name),
    startTime: String(row.startTime),
    endTime: String(row.endTime),
  }))
  const employeeIds = employees.map((employee) => Number(employee.id))
  const [assignmentRows] = await executor.query<RowDataPacket[]>(
    `SELECT assignment.employee_id employeeId,assignment.shift_id shiftId,
            shift.code shiftCode,shift.site_id siteId,
            DATE_FORMAT(assignment.effective_from,'%Y-%m-%d') effectiveFrom,
            DATE_FORMAT(assignment.effective_to,'%Y-%m-%d') effectiveTo,
            assignment.work_days_json workDays
       FROM employee_shift_assignments assignment
       JOIN shifts shift ON shift.id=assignment.shift_id
      WHERE assignment.employee_id IN (${employeeIds.map(() => '?').join(',')})
      ORDER BY assignment.employee_id,assignment.effective_from,assignment.id${lockSql}`,
    employeeIds
  )
  const historyByEmployee = new Map<number, ShiftPlanHistory[]>()
  for (const row of assignmentRows) {
    const employeeId = Number(row.employeeId)
    const history = historyByEmployee.get(employeeId) ?? []
    history.push({
      shiftId: Number(row.shiftId),
      shiftCode: String(row.shiftCode),
      siteId: Number(row.siteId),
      effectiveFrom: String(row.effectiveFrom),
      effectiveTo: row.effectiveTo ? String(row.effectiveTo) : undefined,
      workDays: parseWorkDays(row.workDays),
    })
    historyByEmployee.set(employeeId, history)
  }
  return { employees, shifts, historyByEmployee }
}

function plannerIssue(error: unknown) {
  if (error instanceof ApiError || error instanceof ZodError) {
    return error.message
  }
  return 'Data penugasan gagal divalidasi.'
}

async function previewShiftPlan(
  employeeUids: string[],
  overrides: ShiftAssignmentPlanItemInput[] | undefined,
  auth: AuthContext
) {
  const base = await loadShiftPlanBase(pool, employeeUids, auth, false)
  const overrideByEmployee = new Map(
    (overrides ?? []).map((item) => [item.employeeUid, item])
  )
  const today = jakartaBusinessDate()
  const items = await Promise.all(
    base.employees.map(async (employee) => {
      const recommendation = recommendShiftAssignment({
        candidate: {
          employeeType: String(employee.employeeType),
          historyEffectiveFrom: String(employee.historyEffectiveFrom),
          historyChangeType: String(employee.historyChangeType),
          activeContractStart: employee.activeContractStart
            ? String(employee.activeContractStart)
            : undefined,
          isRenewal: Number(employee.isRenewal) === 1,
          siteId: Number(employee.siteId),
        },
        shifts: base.shifts,
        history: base.historyByEmployee.get(Number(employee.id)) ?? [],
        today,
        goLiveDate: env.ATTENDANCE_GO_LIVE_DATE,
      })
      const override = overrideByEmployee.get(String(employee.uid))
      const shiftUid =
        override?.shiftUid ?? recommendation.recommendedShift?.uid
      const effectiveFrom =
        override?.effectiveFrom ?? recommendation.recommendedEffectiveFrom
      const effectiveTo = override?.effectiveTo
      const workDays =
        override?.workDays ?? recommendation.recommendedWorkDays
      const shift = base.shifts.find((item) => item.uid === shiftUid)
      const issues: string[] = []
      if (!['BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING'].includes(String(employee.employeeType))) {
        issues.push('Jenis karyawan arsip tidak dapat diberi penugasan Shift.')
      }
      if (
        employee.employeeStatus !== 'ACTIVE' ||
        Number(employee.allowsAttendance) !== 1
      ) {
        issues.push('Karyawan belum aktif atau tidak eligible Attendance.')
      }
      if (!shiftUid || !shift) {
        issues.push('Shift belum dipilih atau sudah tidak aktif.')
      } else if (Number(shift.siteId) !== Number(employee.siteId)) {
        issues.push('Shift tidak berasal dari site karyawan saat ini.')
      } else {
        try {
          const context = await loadHistoryContext(
            pool,
            {
              employeeUid: String(employee.uid),
              shiftUid,
              effectiveFrom,
              effectiveTo: effectiveTo ?? null,
              workDays,
            },
            auth,
            false,
            true
          )
          issues.push(...context.blockers)
        } catch (error) {
          issues.push(plannerIssue(error))
        }
      }
      return {
        employeeUid: String(employee.uid),
        employeeNumber: String(employee.employeeNumber),
        fullName: String(employee.fullName),
        employeeType: String(employee.employeeType),
        site: String(employee.site),
        productionModule: employee.productionModule
          ? String(employee.productionModule)
          : undefined,
        productionSection: employee.productionSection
          ? String(employee.productionSection)
          : undefined,
        source: recommendation.source,
        recommendedShiftUid: recommendation.recommendedShift?.uid,
        recommendedShiftCode: recommendation.recommendedShift?.code,
        recommendedShiftName: recommendation.recommendedShift?.name,
        recommendedEffectiveFrom: recommendation.recommendedEffectiveFrom,
        recommendedWorkDays: recommendation.recommendedWorkDays,
        recommendationReason: recommendation.recommendationReason,
        shiftUid,
        shiftCode: shift?.code,
        shiftName: shift?.name,
        effectiveFrom,
        effectiveTo,
        workDays,
        valid: issues.length === 0,
        issues: [...new Set(issues)],
      }
    })
  )
  return {
    items,
    shifts: base.shifts.map(({ id: _id, siteId: _siteId, ...shift }) => shift),
    validCount: items.filter((item) => item.valid).length,
    invalidCount: items.filter((item) => !item.valid).length,
  }
}

async function applyPlannedAssignment(
  conn: PoolConnection,
  input: HistoryInput,
  context: HistoryContext,
  auth: AuthContext,
  request: Request,
  requestId: string,
  changeReason?: string,
  invalidatedSites?: Set<number>
) {
  await assertNoSiteAssistance(conn, Number(context.employee.id), input.effectiveFrom, input.effectiveTo)
  const affected = new Set(context.affectedIds)
  const insertedSegments: Array<{
    id: number
    uid: string
    segment: ShiftAssignmentTimelineSegment
  }> = []
  for (const segment of context.timeline) {
    if (segment.change === 'UNCHANGED') continue
    const uid = randomUUID()
    const [created] = await conn.execute<ResultSetHeader>(
      `INSERT INTO employee_shift_assignments
        (uid,employee_id,shift_id,effective_from,effective_to,work_days_json,
         created_by,updated_by)
       VALUES(?,?,?,?,?,?,?,?)`,
      [
        uid,
        context.employee.id,
        segment.shiftId,
        segment.effectiveFrom,
        segment.effectiveTo,
        JSON.stringify(segment.workDays),
        auth.id,
        auth.id,
      ]
    )
    insertedSegments.push({ id: created.insertId, uid, segment })
  }
  for (const created of insertedSegments) {
    await conn.execute(
      `UPDATE attendance_classification_details
          SET shift_assignment_id=?,updated_by=?
        WHERE employee_id=? AND business_date>=?
          AND (business_date<=? OR ? IS NULL)`,
      [
        created.id,
        auth.id,
        context.employee.id,
        created.segment.effectiveFrom,
        created.segment.effectiveTo,
        created.segment.effectiveTo,
      ]
    )
  }
  if (affected.size) {
    await conn.execute(
      `DELETE FROM employee_shift_assignments
        WHERE id IN (${[...affected].map(() => '?').join(',')})`,
      [...affected]
    )
  }
  const replacement = insertedSegments.find(
    (item) => item.segment.change === 'REPLACEMENT'
  )
  if (!replacement) throw new Error('Assignment pengganti gagal dibuat.')
  const attendance = await reconcileAttendance(
    conn,
    input,
    context,
    replacement.id,
    auth.id,
    changeReason !== undefined
  )
  const reason = changeReason ?? 'Penugasan Shift massal dari alur kesiapan karyawan.'
  const sitesToInvalidate = context.affectedSiteIds.filter((siteId) => !invalidatedSites?.has(siteId))
  const [invalidated] = sitesToInvalidate.length ? await conn.execute<ResultSetHeader>(
    `INSERT INTO attendance_daily_finalization_runs
      (uid,site_id,business_date,trigger_type,status,grace_minutes,reason,
       summary,warnings,requested_by,started_at,finished_at,created_by,updated_by)
     SELECT UUID(),latest.site_id,latest.business_date,'MANUAL','SKIPPED',60,?,
            JSON_OBJECT('invalidatedByBulkShiftPlan',TRUE),JSON_ARRAY(?),?,
            CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3),?,?
       FROM attendance_daily_finalization_runs latest
       WHERE latest.site_id IN (${sitesToInvalidate.map(() => '?').join(',')})
         AND latest.business_date BETWEEN ? AND ?
         AND latest.id=(SELECT MAX(previous.id)
           FROM attendance_daily_finalization_runs previous
          WHERE previous.site_id=latest.site_id
            AND previous.business_date=latest.business_date)
         AND latest.status<>'RUNNING'`,
    [
      reason,
      'Finalisasi perlu dijalankan ulang setelah penugasan Shift massal.',
      auth.id,
      auth.id,
      auth.id,
      ...sitesToInvalidate,
      input.effectiveFrom,
      context.reconciliationTo,
    ]
  ) : [{ affectedRows: 0 }]
  for (const siteId of sitesToInvalidate) invalidatedSites?.add(siteId)
  await writeAudit(
    {
      auth,
      request,
      module: 'ATTENDANCE',
      siteId: Number(context.shift.siteId),
      action: context.existing.length ? 'UPDATE' : 'CREATE',
      table: 'employee_shift_assignments',
      recordId: replacement.id,
      recordUid: replacement.uid,
      description: `Menetapkan Shift massal ${context.shift.name} untuk ${context.employee.fullName}.`,
      reason,
      beforeData: { assignments: context.existing },
      afterData: {
        replacement: responseForContext(context, input).replacement,
        timeline: responseForContext(context, input).timeline,
        attendance,
        invalidatedFinalizationCount: invalidated.affectedRows,
      },
      requestId,
    },
    conn
  )
  return {
    employeeUid: String(context.employee.uid),
    affectedCount: affected.size,
    backdated: input.effectiveFrom < jakartaBusinessDate() ? 1 : 0,
    invalidatedFinalizationCount: invalidated.affectedRows,
  }
}

export const attendanceShiftHistoryRouter = Router()

// Operational backdate is isolated from onboarding and the ordinary batch API.
async function loadBatchBackdate(executor: Executor, input: z.output<typeof shiftAssignmentBatchInput>, auth: AuthContext, lock: boolean) {
  if (input.effectiveFrom >= jakartaBusinessDate()) {
    throw new ApiError(422, 'Alur backdate hanya untuk tanggal mulai sebelum hari ini.')
  }
  const contexts: Array<{ input: HistoryInput; context: HistoryContext }> = []
  for (const employeeUid of [...input.employeeUids].sort()) {
    const historyInput: HistoryInput = { ...input, employeeUid, effectiveTo: input.effectiveTo ?? null }
    const context = await loadHistoryContext(executor, historyInput, auth, lock, true)
    const lockSql = lock ? ' FOR UPDATE' : ''
    const [runs] = await executor.query<RowDataPacket[]>(
      `SELECT run.id FROM payroll_runs run JOIN payroll_periods period ON period.id=run.payroll_period_id
        WHERE period.site_id IN (${context.affectedSiteIds.map(() => '?').join(',')})
          AND period.period_start<=? AND period.period_end>=? AND run.status='PROCESSING'${lockSql}`,
      [...context.affectedSiteIds, context.reconciliationTo, input.effectiveFrom]
    )
    if (runs.length) context.blockers.push('Payroll sedang dihitung pada rentang ini.')
    const [corrections] = await executor.query<RowDataPacket[]>(
      `SELECT correction.id FROM attendance_corrections correction
        JOIN attendance_records record ON record.id=correction.attendance_record_id
        WHERE record.employee_id=? AND record.business_date BETWEEN ? AND ?
          AND correction.approval_status='PENDING'${lockSql}`,
      [context.employee.id, input.effectiveFrom, context.reconciliationTo]
    )
    const [classifications] = await executor.query<RowDataPacket[]>(
      `SELECT detail.id FROM attendance_classification_details detail
        JOIN attendance_classification_requests request ON request.id=detail.request_id
        WHERE detail.employee_id=? AND detail.business_date BETWEEN ? AND ?
          AND request.approval_status='PENDING'${lockSql}`,
      [context.employee.id, input.effectiveFrom, context.reconciliationTo]
    )
    if (corrections.length || classifications.length) context.blockers.push('Ada koreksi atau klasifikasi Attendance yang masih menunggu keputusan.')
    contexts.push({ input: historyInput, context })
  }
  const items = contexts.map(({ input: itemInput, context }) => ({
    employeeUid: itemInput.employeeUid,
    employeeNumber: String(context.employee.employeeNumber),
    employeeName: String(context.employee.fullName),
    canApply: context.blockers.length === 0,
    blockers: context.blockers,
    attendanceCount: context.impact.attendanceRecords,
  }))
  const previewToken = createHash('sha256').update(JSON.stringify({
    input: { ...input, employeeUids: [...input.employeeUids].sort() },
    contexts: contexts.map(({ context }) => ({
      existing: context.existing, timeline: context.timeline, shift: context.shift,
      impact: context.impact, blockers: context.blockers,
      reconciliationTo: context.reconciliationTo, affectedSiteIds: context.affectedSiteIds,
    })),
  })).digest('hex')
  return { contexts, items, previewToken, canApply: items.every((item) => item.canApply) }
}

attendanceShiftHistoryRouter.post('/shift-assignments/backdate/preview', requirePermission('attendance.manage_shift'), async (req, res, next) => {
  try {
    const input = shiftAssignmentBatchInput.parse(req.body)
    const result = await loadBatchBackdate(pool, input, res.locals.auth as AuthContext, false)
    res.json({ items: result.items, canApply: result.canApply, previewToken: result.previewToken })
  } catch (error) { next(error) }
})

attendanceShiftHistoryRouter.post('/shift-assignments/backdate/apply', requirePermission('attendance.manage_shift'), async (req, res, next) => {
  let conn: PoolConnection | null = null
  try {
    const { reason: rawReason, previewToken: rawToken, ...rawInput } = z.record(z.string(), z.unknown()).parse(req.body)
    const reason = z.string().trim().min(10).max(500).parse(rawReason)
    const previewToken = z.string().regex(/^[a-f0-9]{64}$/).parse(rawToken)
    const input = shiftAssignmentBatchInput.parse(rawInput)
    const auth = res.locals.auth as AuthContext
    conn = await pool.getConnection()
    await conn.beginTransaction()
    const result = await loadBatchBackdate(conn, input, auth, true)
    const blocked = result.items.find((item) => !item.canApply)
    if (blocked) throw new ApiError(409, `${blocked.employeeNumber}: ${blocked.blockers[0]}`)
    if (result.previewToken !== previewToken) throw new ApiError(409, 'Data berubah sejak pratinjau. Tinjau ulang sebelum menerapkan perubahan.')
    const requestId = `SHIFT-BACKDATE-${randomUUID()}`
    const results = []
    const invalidatedSites = new Set<number>()
    for (const item of result.contexts) {
      results.push(await applyPlannedAssignment(conn, item.input, item.context, auth, req as Request, requestId, reason, invalidatedSites))
    }
    await conn.commit()
    res.status(201).json({ createdCount: results.length, invalidatedFinalizationCount: results.reduce((sum, item) => sum + item.invalidatedFinalizationCount, 0) })
  } catch (error) {
    if (conn) await conn.rollback()
    next(error)
  } finally { conn?.release() }
})

attendanceShiftHistoryRouter.post(
  '/shift-assignment-plans/preview',
  requirePermission('attendance.manage_shift'),
  async (req, res, next) => {
    try {
      const input = shiftAssignmentPlanPreviewInput.parse(req.body)
      res.json(
        await previewShiftPlan(
          input.employeeUids,
          input.items,
          res.locals.auth as AuthContext
        )
      )
    } catch (error) {
      next(error)
    }
  }
)

attendanceShiftHistoryRouter.post(
  '/shift-assignment-plans/apply',
  requirePermission('attendance.manage_shift'),
  async (req, res, next) => {
    let conn: PoolConnection | null = null
    let stage: ApplyStage = 'memeriksa data terbaru'
    try {
      const input = shiftAssignmentPlanApplyInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      const ordered = input.items
        .slice()
        .sort((left, right) => left.employeeUid.localeCompare(right.employeeUid))
      conn = await pool.getConnection()
      await conn.beginTransaction()
      await loadShiftPlanBase(
        conn,
        ordered.map((item) => item.employeeUid),
        auth,
        true
      )
      const contexts: Array<{
        input: HistoryInput
        context: HistoryContext
      }> = []
      for (const item of ordered) {
        const historyInput: HistoryInput = {
          employeeUid: item.employeeUid,
          shiftUid: item.shiftUid,
          effectiveFrom: item.effectiveFrom,
          effectiveTo: item.effectiveTo ?? null,
          workDays: item.workDays,
        }
        const context = await loadHistoryContext(
          conn,
          historyInput,
          auth,
          true,
          true
        )
        if (context.blockers.length) {
          throw new ApiError(
            409,
            `${context.employee.employeeNumber}: ${context.blockers[0]}`
          )
        }
        contexts.push({ input: historyInput, context })
      }

      stage = 'menyusun ulang periode penugasan'
      const requestId = `SHIFT-PLAN-${randomUUID()}`
      const results = []
      for (const item of contexts) {
        results.push(
          await applyPlannedAssignment(
            conn,
            item.input,
            item.context,
            auth,
            req as Request,
            requestId
          )
        )
      }
      stage = 'menyimpan perubahan'
      await conn.commit()
      res.status(201).json({
        createdCount: results.length,
        closedPreviousCount: results.reduce(
          (total, result) => total + result.affectedCount,
          0
        ),
        backdatedCount: results.reduce(
          (total, result) => total + result.backdated,
          0
        ),
        invalidatedFinalizationCount: results.reduce(
          (total, result) =>
            total + result.invalidatedFinalizationCount,
          0
        ),
        employeeUids: results.map((result) => result.employeeUid),
      })
    } catch (error) {
      if (conn) {
        try {
          await conn.rollback()
        } catch (rollbackError) {
          const databaseError = rollbackError as {
            code?: string
            errno?: number
          }
          process.stderr.write(`${JSON.stringify({
            scope: 'attendance-shift-plan',
            message: 'Rollback penugasan massal gagal.',
            code: databaseError.code ?? 'UNKNOWN',
            errno: databaseError.errno ?? null,
          })}\n`)
        }
      }
      next(historicalCorrectionError(error, stage))
    } finally {
      conn?.release()
    }
  }
)

attendanceShiftHistoryRouter.post(
  '/shift-assignments/history/preview',
  requirePermission('attendance.manage_shift'),
  async (req, res, next) => {
    try {
      const input = historicalShiftAssignmentPreviewInput.parse(req.body)
      const context = await loadHistoryContext(
        pool,
        input,
        res.locals.auth as AuthContext,
        false
      )
      res.json(responseForContext(context, input))
    } catch (error) {
      next(error)
    }
  }
)

attendanceShiftHistoryRouter.post(
  '/shift-assignments/history/apply',
  requirePermission('attendance.manage_shift'),
  async (req, res, next) => {
    let conn: PoolConnection | null = null
    let stage: ApplyStage = 'memeriksa data terbaru'
    try {
      conn = await pool.getConnection()
      const input = historicalShiftAssignmentApplyInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      await conn.beginTransaction()
      const context = await loadHistoryContext(conn, input, auth, true)
      if (context.blockers.length) {
        throw new ApiError(409, context.blockers[0])
      }

      stage = 'menyusun ulang periode penugasan'
      await assertNoSiteAssistance(conn, Number(context.employee.id), input.effectiveFrom, input.effectiveTo)
  const affected = new Set(context.affectedIds)
      const insertedSegments: Array<{ id: number; uid: string; segment: ShiftAssignmentTimelineSegment }> = []
      for (const segment of context.timeline) {
        if (segment.change === 'UNCHANGED') continue
        const uid = randomUUID()
        const [created] = await conn.execute<ResultSetHeader>(
          `INSERT INTO employee_shift_assignments
            (uid,employee_id,shift_id,effective_from,effective_to,work_days_json,created_by,updated_by)
           VALUES(?,?,?,?,?,?,?,?)`,
          [uid, context.employee.id, segment.shiftId, segment.effectiveFrom,
            segment.effectiveTo, JSON.stringify(segment.workDays), auth.id, auth.id]
        )
        insertedSegments.push({ id: created.insertId, uid, segment })
      }
      for (const created of insertedSegments) {
        await conn.execute(
          `UPDATE attendance_classification_details
              SET shift_assignment_id=?,updated_by=?
            WHERE employee_id=? AND business_date>=?
              AND (business_date<=? OR ? IS NULL)`,
          [created.id, auth.id, context.employee.id, created.segment.effectiveFrom,
            created.segment.effectiveTo, created.segment.effectiveTo]
        )
      }
      if (affected.size) {
        await conn.execute(
          `DELETE FROM employee_shift_assignments WHERE id IN (${[...affected].map(() => '?').join(',')})`,
          [...affected]
        )
      }
      const replacement = insertedSegments.find(
        (item) => item.segment.change === 'REPLACEMENT'
      )
      if (!replacement) throw new Error('Assignment pengganti gagal dibuat.')

      stage = 'menyesuaikan data Attendance'
      const attendance = await reconcileAttendance(
        conn,
        input,
        context,
        replacement.id,
        auth.id
      )
      stage = 'menandai finalisasi untuk diulang'
      const [invalidated] = await conn.execute<ResultSetHeader>(
        `INSERT INTO attendance_daily_finalization_runs
          (uid,site_id,business_date,trigger_type,status,grace_minutes,reason,
           summary,warnings,requested_by,started_at,finished_at,created_by,updated_by)
         SELECT UUID(),latest.site_id,latest.business_date,'MANUAL','SKIPPED',60,?,
                JSON_OBJECT('invalidatedByShiftCorrection',TRUE),JSON_ARRAY(?),?,
                CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3),?,?
           FROM attendance_daily_finalization_runs latest
           WHERE latest.site_id IN (${context.affectedSiteIds.map(() => '?').join(',')})
             AND latest.business_date BETWEEN ? AND ?
            AND latest.id=(SELECT MAX(previous.id)
              FROM attendance_daily_finalization_runs previous
             WHERE previous.site_id=latest.site_id
               AND previous.business_date=latest.business_date)
            AND latest.status<>'RUNNING'`,
        [input.reason, 'Finalisasi perlu dijalankan ulang setelah koreksi histori Shift.',
          auth.id, auth.id, auth.id, ...context.affectedSiteIds,
          input.effectiveFrom, context.reconciliationTo]
      )
      const splitAssignmentCount = insertedSegments.filter(
        (item) => item.segment.change === 'SPLIT'
      ).length
      const adjustedAssignmentCount = insertedSegments.filter(
        (item) => item.segment.change !== 'REPLACEMENT'
      ).length
      stage = 'mencatat histori perubahan'
      await writeAudit(
        {
          auth,
          request: req as Request,
          module: 'ATTENDANCE',
          siteId: Number(context.shift.siteId),
          action: 'UPDATE',
          table: 'employee_shift_assignments',
          recordId: replacement.id,
          recordUid: replacement.uid,
          description: `Mengoreksi histori Shift ${context.employee.fullName} untuk ${input.effectiveFrom} s.d. ${input.effectiveTo ?? 'seterusnya'}.`,
          reason: input.reason,
          beforeData: { assignments: context.existing },
          afterData: {
            replacement: responseForContext(context, input).replacement,
            timeline: responseForContext(context, input).timeline,
            attendance,
            invalidatedFinalizationCount: invalidated.affectedRows,
          },
        },
        conn
      )
      stage = 'menyimpan perubahan'
      await conn.commit()
      res.status(201).json({
        assignmentUid: replacement.uid,
        adjustedAssignmentCount,
        deletedAssignmentCount: affected.size,
        splitAssignmentCount,
        reconciledAttendanceCount: attendance.reconciled,
        removedSyntheticAttendanceCount: attendance.removedSynthetic,
        invalidatedFinalizationCount: invalidated.affectedRows,
      })
    } catch (error) {
      if (conn) {
        try {
          await conn.rollback()
        } catch (rollbackError) {
          const databaseError = rollbackError as { code?: string; errno?: number }
          process.stderr.write(`${JSON.stringify({
            scope: 'attendance-shift-history',
            message: 'Rollback koreksi gagal.',
            code: databaseError.code ?? 'UNKNOWN',
            errno: databaseError.errno ?? null,
          })}\n`)
        }
      }
      next(historicalCorrectionError(error, stage))
    } finally {
      conn?.release()
    }
  }
)
