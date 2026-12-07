import { employeeSiteAssistancesRouter } from './employee-site-assistances.js'
import { assertNoSiteAssistance } from '../lib/employee-site-assistance.js'
import { importedPocokan, pocokanFilter, pocokanFields, resolvePocokan } from '../lib/employee-pocokan.js'
import { batchContractStatusChange, batchContractStatusChangeInput, scheduleContractStatusChangeOnConnection } from '../lib/batch-contract-status-change.js'
import { employeeLegacyCopyRouter } from './employee-legacy-copy.js'
import { employeeExportRouter } from './employee-export.js'
import { z } from 'zod'
import { Router, type Request } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import type { PoolConnection } from 'mysql2/promise'
import { randomUUID } from 'node:crypto'
import { retryScheduledMutation } from '../lib/scheduled-mutations.js'
import {
  assertTypeChangeContractBoundary,
  resolveScheduledTrainingTransition,
  assertNoLinkedTransitionContract,
  transitionMetadata,
} from '../lib/scheduled-training-transition.js'
import { employeeJoinDateIssue } from '../lib/employee-join-dates.js'
import { googleDriveDocument } from '../lib/google-drive-document.js'
import { contractNotesForDisplay } from '../lib/contract-notes.js'
import { actionableEmployeeSql, employeeNoteInput, employeeNotesForDisplay, legacyArchiveOriginSql, legacyImportSql } from '../lib/employee-archive-policy.js'
import { env } from '../config.js'
import { pool } from '../db.js'
import { writeAudit } from '../lib/audit.js'
import {
  assertScheduledStatusWithinContract,
  cronConflict,
  paginationMeta,
} from '../lib/contract-lifecycle-policy.js'
import {
  assertContractRules,
  activateContractsBatch,
  assertNoOpenScheduledStatusChange,
  businessDate,
  cancelActiveContractActivation,
  closeExpiredContractEmployeeStatus,
  resolveActiveContractConflict,
  synchronizeActiveContractAfterEdit,
  transitionContract,
} from '../lib/contract-lifecycle.js'
import {
  acquireContractNumberLock,
  canPreserveContractNumberSequence,
  contractNumberSiteFromSnapshot,
  formatContractNumber,
  nextContractNumberSequence,
  releaseContractNumberLock,
} from '../lib/contract-number.js'
import { runContractsReconcile } from '../lib/cron-reconcile.js'
import { educationLevelSchema } from '../lib/education-level.js'
import {
  contractEmployeeTypeRuleMessage,
  contractTypeRuleMessage,
  isContractEmployeeTypeCombinationAllowed,
  isContractTypeAllowed,
} from '../lib/employee-contract-policy.js'
import {
  EmployeeNumberSequenceExhaustedError,
  reserveEmployeeNumber,
} from '../lib/employee-number.js'
import { ApiError } from '../lib/errors.js'
import { reconcileProductionAssignmentsAtEmploymentBoundary } from '../lib/production-assignment-lifecycle.js'
import { reconcileShiftAssignmentsAtSiteBoundary } from '../lib/employee-shift-site-boundary.js'
import {
  authenticate,
  requirePermission,
  type AuthContext,
} from '../middleware/authenticate.js'
import { employeeIdCardsRouter } from './employee-id-cards.js'
import { employeeSummaryRouter } from './employee-summary.js'
import { reserveEmployeeNickname } from '../lib/employee-nickname.js'
import { claimEmployeeIdentityKeys, lockEmployeeIdentity } from '../lib/employee-identity.js'
import { assertEmployeeRehireAllowed } from '../lib/employee-rehire-policy.js'

const siteCode = z.enum(['JEPARA', 'SEMARANG', 'KLATEN'])
const optional = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value) => value ?? undefined)
const optionalDate = z
  .string()
  .date()
  .optional()
  .nullable()
  .transform((value) => value ?? undefined)
const apiOptionalDate = z.string().date().nullable().optional()
const optionalRtrw = z
  .string()
  .trim()
  .regex(/^\d{3}\/\d{3}$/, 'RT/RW wajib berformat 001/002.')
  .optional()
  .nullable()
  .transform((value) => value ?? undefined)
const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email('Email tidak valid.')
  .optional()
  .nullable()
  .transform((value) => value ?? undefined)
const employeeInputShape = {
  ...pocokanFields,
  fullName: z.string().trim().min(2), nickname: optional,
  employeeType: z.enum(['BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING']), employeeStatus: z.enum(['ACTIVE', 'RESIGNED', 'INACTIVE', 'LEAVE']), site: siteCode,
  department: optional, position: optional, workGroup: optional, productionModuleSectionUid: z.string().uuid().optional(), joinDate: z.string().date(), permanentDate: optionalDate,
  resignDate: optionalDate, resignReason: optional, gender: z.enum(['LAKI-LAKI', 'PEREMPUAN', 'MALE', 'FEMALE']), birthPlace: optional, birthDate: optionalDate,
  maritalStatus: z.enum(['BELUM_KAWIN', 'KAWIN', 'CERAI_HIDUP', 'CERAI_MATI', 'SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED']).optional(), religion: optional, educationLevel: educationLevelSchema, address: optional, rtrw: optionalRtrw, kelurahan: optional, kecamatan: optional, city: optional, province: optional,
  postalCode: optional, phone: optional, email: optionalEmail, emergencyContactName: optional, emergencyContactPhone: optional, emergencyContactRelation: optional,
  nationalIdNumber: optional, familyCardNumber: optional, taxNumber: optional, bankName: optional, bankAccountNumber: optional, bankAccountName: optional,
  bpjsHealthNumber: optional, bpjsEmploymentNumber: optional, photoUid: z.string().uuid().optional(), notes: optional,
  joinDateTraining: apiOptionalDate, joinDateBorong: apiOptionalDate,
}
const employeeInput = z.object(employeeInputShape).strict()
  .superRefine((value, ctx) => {
    const issue = employeeJoinDateIssue(value)
    if (issue) ctx.addIssue({ code: 'custom', path: [issue.field], message: issue.message })
  })
const {
  employeeStatus: _employeeStatus,
  photoUid: _photoUid,
  productionModuleSectionUid: _productionModuleSectionUid,
  ...employeeImportShape
} = employeeInputShape
const importedEmployeeNumber = z
  .string()
  .trim()
  .max(50, 'ID karyawan maksimal 50 karakter.')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._/-]*$/,
    'ID karyawan hanya boleh berisi huruf, angka, titik, garis miring, garis bawah, atau tanda minus.'
  )
  .optional()
const employeeImportRowInput = z
  .object({
    ...employeeImportShape,
    isPocokan: importedPocokan,
    employeeNumber: importedEmployeeNumber,
    employeeType: z.enum(['BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING']),
    departmentCode: z.string().trim().min(1, 'Kode departemen wajib diisi.'),
    positionCode: z.string().trim().min(1, 'Kode jabatan wajib diisi.'),
    workGroupCode: optional,
    productionModuleCode: optional,
    productionSectionCode: optional,
  })
  .strict()
const employeeImportInput = z.object({
  items: z.array(z.unknown()).min(1, 'File tidak memiliki baris data.').max(200, 'Satu file maksimal 200 karyawan.'),
})
const mutationInput = z.object({
  site: siteCode, department: optional, position: optional, workGroup: optional, productionModuleSectionUid: z.string().uuid().optional(), employeeType: z.enum(['BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING']),
  effectiveFrom: z.string().date(),
  changeType: z.enum(['TRANSFER', 'PROMOTION', 'DEMOTION', 'DEPARTMENT_CHANGE', 'TYPE_CHANGE', 'GROUP_CHANGE', 'PRODUCTION_ASSIGNMENT_CHANGE', 'OTHER']), referenceNumber: optional, reason: optional, notes: optional,
})
const mutationDeleteInput = z.object({
  reason: z.string().trim().min(10, 'Alasan penghapusan minimal 10 karakter.'),
  confirmation: z.literal('HAPUS'),
})
const registrationCorrectionInput = z.object({
  site: siteCode,
  joinDate: z.string().date(),
  department: optional,
  position: optional,
  workGroup: optional,
  productionModuleSectionUid: z.string().uuid().optional(),
  employeeType: z.enum(['BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING']),
  reason: z.string().trim().min(3, 'Alasan koreksi wajib diisi.'),
})
const mutationBatchInput = z
  .object({
    items: z
      .array(z.object({ employeeUid: z.string().uuid(), input: mutationInput }))
      .min(1, 'Pilih minimal satu karyawan.')
      .max(25, 'Satu batch maksimal 25 karyawan.'),
  })
  .superRefine(({ items }, context) => {
    const seen = new Set<string>()
    items.forEach((item, index) => {
      if (seen.has(item.employeeUid)) {
        context.addIssue({
          code: 'custom',
          path: ['items', index, 'employeeUid'],
          message: 'Karyawan tidak boleh dipilih lebih dari sekali.',
        })
      }
      seen.add(item.employeeUid)
    })
  })

function normalizeMutationImportDate(value: unknown) {
  if (typeof value !== 'string') return value
  const normalized = value.trim()
  const displayDate = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(normalized)
  if (!displayDate) return normalized
  const isoDate = `${displayDate[3]}-${displayDate[2]}-${displayDate[1]}`
  const date = new Date(`${isoDate}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(displayDate[3]) &&
    date.getUTCMonth() + 1 === Number(displayDate[2]) &&
    date.getUTCDate() === Number(displayDate[1])
    ? isoDate
    : normalized
}

function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

type MutationRowQuery = (
  sql: string,
  values: unknown[]
) => Promise<RowDataPacket[]>

type MutationTimeline = {
  base: RowDataPacket
  laterStatusHistories: RowDataPacket[]
  effectiveTo: string | null
}

async function resolveMutationTimeline(
  queryRows: MutationRowQuery,
  input: {
    employeeId: number
    employeeNumber: string
    effectiveFrom: string
    changeType: z.infer<typeof mutationInput>['changeType']
    lock?: boolean
  }
): Promise<MutationTimeline> {
  const rows = await queryRows(
    `SELECT history.id,history.site_id siteId,
            history.department_id departmentId,
            history.position_id positionId,
            history.work_group_id workGroupId,
            history.production_module_section_id productionModuleSectionId,
            history.employee_type_id employeeTypeId,
            history.employee_status_id statusId,
            history.change_type changeType,
            DATE_FORMAT(history.effective_from,'%Y-%m-%d') effectiveFrom,
            DATE_FORMAT(history.effective_to,'%Y-%m-%d') effectiveTo
       FROM employee_employment_histories history
      WHERE history.employee_id=?
        AND (history.effective_from<=?
             AND (history.effective_to IS NULL OR history.effective_to>=?)
             OR history.effective_from>?)
      ORDER BY history.effective_from,history.id${input.lock ? ' FOR UPDATE' : ''}`,
    [
      input.employeeId,
      input.effectiveFrom,
      input.effectiveFrom,
      input.effectiveFrom,
    ]
  )
  const covering = rows.filter(
    (history) =>
      String(history.effectiveFrom) <= input.effectiveFrom &&
      (!history.effectiveTo || String(history.effectiveTo) >= input.effectiveFrom)
  )
  if (covering.length !== 1) {
    throw new ApiError(
      409,
      `Histori penempatan ${input.employeeNumber} pada ${input.effectiveFrom} tidak ditemukan atau bertumpang tindih.`
    )
  }
  const base = covering[0]
  if (input.effectiveFrom <= String(base.effectiveFrom)) {
    throw new ApiError(
      422,
      `Tanggal efektif ${input.employeeNumber} harus setelah awal histori penempatan yang berlaku.`
    )
  }
  const laterStatusHistories = rows.filter(
    (history) => String(history.effectiveFrom) > input.effectiveFrom
  )
  if (laterStatusHistories.length) {
    if (input.changeType !== 'TRANSFER') {
      throw new ApiError(
        422,
        `Mutasi historis ${input.employeeNumber} yang melewati histori berikutnya hanya mendukung Mutasi Site.`
      )
    }
    const placementFields = [
      'siteId',
      'departmentId',
      'positionId',
      'workGroupId',
      'productionModuleSectionId',
      'employeeTypeId',
    ]
    const unsafeHistory = laterStatusHistories.find(
      (history) =>
        String(history.changeType) !== 'STATUS_CHANGE' ||
        placementFields.some(
          (field) => Number(history[field] ?? 0) !== Number(base[field] ?? 0)
        )
    )
    if (unsafeHistory) {
      throw new ApiError(
        409,
        `Mutasi historis ${input.employeeNumber} melewati perubahan penempatan lain dan tidak aman diterapkan otomatis.`
      )
    }
  }
  return {
    base,
    laterStatusHistories,
    effectiveTo: laterStatusHistories[0]
      ? addDays(String(laterStatusHistories[0].effectiveFrom), -1)
      : null,
  }
}

async function applyEffectiveMutationHistory(
  conn: PoolConnection,
  input: {
    employeeId: number
    employeeNumber: string
    effectiveFrom: string
    changeType: z.infer<typeof mutationInput>['changeType']
    refs: RowDataPacket
    mutationUid: string
    referenceNumber?: string
    reason?: string
    notes?: string
    actorUserId: number
  }
) {
  await assertNoSiteAssistance(conn, input.employeeId, input.effectiveFrom)
  const timeline = await resolveMutationTimeline(
    async (sql, values) => {
      const [rows] = await conn.query<RowDataPacket[]>(sql, values)
      return rows
    },
    { ...input, lock: true }
  )
  await conn.execute(
    `UPDATE employee_employment_histories
        SET effective_to=DATE_SUB(?,INTERVAL 1 DAY),updated_by=?
      WHERE id=?`,
    [input.effectiveFrom, input.actorUserId, timeline.base.id]
  )
  await conn.execute(
    `INSERT INTO employee_employment_histories(
       uid,employee_id,site_id,department_id,position_id,work_group_id,
       production_module_section_id,employee_type_id,employee_status_id,
       effective_from,effective_to,change_type,reference_number,reason,notes,
       created_by,updated_by
     ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      input.mutationUid,
      input.employeeId,
      input.refs.siteId,
      input.refs.departmentId,
      input.refs.positionId,
      input.refs.workGroupId,
      input.refs.productionModuleSectionId,
      input.refs.typeId,
      timeline.base.statusId,
      input.effectiveFrom,
      timeline.effectiveTo,
      input.changeType,
      empty(input.referenceNumber),
      empty(input.reason),
      empty(input.notes),
      input.actorUserId,
      input.actorUserId,
    ]
  )
  if (timeline.laterStatusHistories.length) {
    await conn.execute(
      `UPDATE employee_employment_histories
          SET site_id=?,department_id=?,position_id=?,work_group_id=?,
              production_module_section_id=?,employee_type_id=?,updated_by=?
        WHERE employee_id=? AND effective_from>?
          AND change_type='STATUS_CHANGE'`,
      [
        input.refs.siteId,
        input.refs.departmentId,
        input.refs.positionId,
        input.refs.workGroupId,
        input.refs.productionModuleSectionId,
        input.refs.typeId,
        input.actorUserId,
        input.employeeId,
        input.effectiveFrom,
      ]
    )
  }
  return timeline
}

async function assertHistoricalMutationSafe(
  queryRows: MutationRowQuery,
  input: {
    employeeId: number
    employeeNumber: string
    effectiveFrom: string
    targetSiteId: number
  }
) {
  if (input.effectiveFrom >= businessDate()) return
  const rows = await queryRows(
    `SELECT
       (SELECT COUNT(*) FROM attendance_records
         WHERE employee_id=? AND business_date>=?) attendanceRecords,
       (SELECT COUNT(*) FROM attendance_scan_events
         WHERE employee_id=? AND DATE(scanned_at)>=?) attendanceScans,
       (SELECT COUNT(*) FROM attendance_classification_requests
         WHERE employee_id=? AND end_date>=?
           AND approval_status IN ('PENDING','APPROVED')) attendanceClassifications,
       (SELECT COUNT(*) FROM production_transactions
         WHERE employee_id=? AND business_date>=?) productionTransactions,
       (SELECT COUNT(*) FROM payroll_employee_results result
          JOIN payroll_periods period ON period.id=result.payroll_period_id
         WHERE result.employee_id=? AND period.period_end>=?) payrollResults,
       (SELECT COUNT(*) FROM payroll_bpjs_monthly_settlements
         WHERE employee_id=?
           AND contribution_month>=DATE_FORMAT(?,'%Y-%m-01')) bpjsSettlements,
       (SELECT COUNT(*) FROM employee_shift_assignments assignment
          JOIN shifts shift_row ON shift_row.id=assignment.shift_id
         WHERE assignment.employee_id=? AND shift_row.site_id<>?
           AND assignment.effective_from>=?) futureShiftAssignments`,
    [
      input.employeeId,
      input.effectiveFrom,
      input.employeeId,
      input.effectiveFrom,
      input.employeeId,
      input.effectiveFrom,
      input.employeeId,
      input.effectiveFrom,
      input.employeeId,
      input.effectiveFrom,
      input.employeeId,
      input.effectiveFrom,
      input.employeeId,
      input.targetSiteId,
      input.effectiveFrom,
    ]
  )
  const dependency = rows[0] ?? {}
  const labels: Array<[string, string]> = [
    ['attendanceRecords', 'Attendance'],
    ['attendanceScans', 'scan Attendance'],
    ['attendanceClassifications', 'klasifikasi Attendance'],
    ['productionTransactions', 'transaksi Produksi'],
    ['payrollResults', 'hasil Payroll'],
    ['bpjsSettlements', 'settlement BPJS'],
    ['futureShiftAssignments', 'penugasan Shift lanjutan beda site'],
  ]
  const blockers = labels.flatMap(([key, label]) => {
    const count = Number(dependency[key] ?? 0)
    return count > 0 ? [`${count} ${label}`] : []
  })
  if (blockers.length) {
    throw new ApiError(
      422,
      `Mutasi mundur ${input.employeeNumber} diblokir karena sejak ${input.effectiveFrom} sudah ada ${blockers.join(', ')}.`
    )
  }
}

const mutationImportRowInput = z
  .object({
    employeeNumber: z
      .string()
      .trim()
      .min(1, 'ID karyawan wajib diisi.')
      .max(50),
    employeeName: optional,
    targetSite: siteCode,
    targetDepartmentCode: optional,
    targetProductionModuleCode: z
      .string()
      .trim()
      .min(1, 'Kode modul produksi wajib diisi.'),
    targetProductionSectionCode: z
      .string()
      .trim()
      .min(1, 'Kode Bagian produksi wajib diisi.'),
    effectiveFrom: z.preprocess(
      normalizeMutationImportDate,
      z
        .string()
        .date('Tanggal efektif wajib berformat DD/MM/YYYY atau YYYY-MM-DD.')
    ),
  })
  .strict()

const mutationImportInput = z.object({
  mutationType: z.literal('SITE_MUTATION'),
  reason: z
    .string()
    .trim()
    .min(3, 'Alasan mutasi minimal 3 karakter.')
    .max(255),
  items: z
    .array(z.unknown())
    .min(1, 'File tidak memiliki baris data.')
    .max(200, 'Satu file maksimal 200 karyawan.'),
})
const contractFields = {
  contractType: z.string().trim().min(1),
  startDate: z.string().date(),
  endDate: optionalDate,
  signedDate: optionalDate,
  issuedFileUid: z.string().uuid().optional(),
  notes: optional,
}
const contractCreateInput = z
  .object({
    ...contractFields,
    renewalSourceContractUid: z.string().uuid().optional(),
  })
  .refine((value) => !value.endDate || value.endDate >= value.startDate, {
    message: 'Tanggal kontrak tidak valid.',
    path: ['endDate'],
  })
const contractUpdateInput = z
  .object(contractFields)
  .strict()
  .refine((value) => !value.endDate || value.endDate >= value.startDate, {
    message: 'Tanggal kontrak tidak valid.',
    path: ['endDate'],
  })
const contractBatchInput = z
  .object({
    items: z
      .array(
        z.object({
          employeeUid: z.string().uuid(),
          input: z
            .object({
              contractType: z.string().trim().min(1),
              startDate: z.string().date(),
              endDate: optionalDate,
              notes: optional,
            })
            .refine((value) => !value.endDate || value.endDate >= value.startDate, {
              message: 'Tanggal kontrak tidak valid.',
              path: ['endDate'],
            }),
        })
      )
      .min(1, 'Pilih minimal satu karyawan.')
      .max(200, 'Satu batch maksimal 200 karyawan.'),
  })
  .superRefine(({ items }, context) => {
    const seen = new Set<string>()
    items.forEach((item, index) => {
      if (seen.has(item.employeeUid)) {
        context.addIssue({
          code: 'custom',
          path: ['items', index, 'employeeUid'],
          message: 'Karyawan tidak boleh dipilih lebih dari sekali.',
        })
      }
      seen.add(item.employeeUid)
    })
  })
const contractBatchActivationInput = z.object({
  contractUids: z.array(z.string().uuid()).min(1).max(200),
}).superRefine(({ contractUids }, context) => {
  const seen = new Set<string>()
  contractUids.forEach((uid, index) => {
    if (seen.has(uid)) {
      context.addIssue({
        code: 'custom',
        path: ['contractUids', index],
        message: 'Kontrak tidak boleh dipilih lebih dari sekali.',
      })
    }
    seen.add(uid)
  })
})
const contractRenewalSourceInput = z.object({
  sourceContractUids: z.array(z.string().uuid()).min(1, 'Pilih minimal satu kontrak.').max(50, 'Satu batch perpanjangan maksimal 50 kontrak.'),
}).superRefine(({ sourceContractUids }, context) => {
  const seen = new Set<string>()
  sourceContractUids.forEach((uid, index) => {
    if (seen.has(uid)) context.addIssue({ code: 'custom', path: ['sourceContractUids', index], message: 'Kontrak sumber tidak boleh dipilih lebih dari sekali.' })
    seen.add(uid)
  })
})
const contractRenewalBatchInput = z.object({
  items: z.array(z.object({
    sourceContractUid: z.string().uuid(),
    input: z.object({ contractType: z.string().trim().min(1), startDate: z.string().date(), endDate: optionalDate, notes: optional })
      .refine((value) => !value.endDate || value.endDate >= value.startDate, { message: 'Tanggal kontrak tidak valid.', path: ['endDate'] }),
  })).min(1, 'Pilih minimal satu kontrak.').max(50, 'Satu batch perpanjangan maksimal 50 kontrak.'),
}).superRefine(({ items }, context) => {
  const seen = new Set<string>()
  items.forEach((item, index) => {
    if (seen.has(item.sourceContractUid)) context.addIssue({ code: 'custom', path: ['items', index, 'sourceContractUid'], message: 'Kontrak sumber tidak boleh dipilih lebih dari sekali.' })
    seen.add(item.sourceContractUid)
  })
})
const documentInput = z.object({
  documentType: z.string().trim().min(1), documentNumber: optional, name: z.string().trim().min(1), fileUid: z.string().uuid().optional(),
  externalUrl: z.string().trim().max(1000).refine((url) => Boolean(googleDriveDocument(url)), 'Gunakan tautan file Google Drive HTTPS yang valid.').optional(),
  issuedDate: optionalDate, expiryDate: optionalDate, status: z.enum(['ACTIVE', 'EXPIRED', 'REVOKED', 'ARCHIVED']), notes: optional,
}).refine((value) => Boolean(value.fileUid) !== Boolean(value.externalUrl), { message: 'Pilih satu sumber dokumen: upload file atau tautan Google Drive.', path: ['externalUrl'] })
  .refine((value) => !value.issuedDate || !value.expiryDate || value.expiryDate >= value.issuedDate, { message: 'Tanggal dokumen tidak valid.', path: ['expiryDate'] })
const documentCreateInput = documentInput.safeExtend({ idempotencyKey: z.string().uuid().optional() })
const scheduledStatusChangeInput = z.object({
  action: z.enum(['TERMINATE', 'RESIGN']),
  effectiveDate: z.string().date(),
  reason: z.string().trim().min(1, 'Alasan wajib diisi.').max(500),
})
const printSnapshotsInput = z.object({
  contractUids: z.array(z.string().uuid()).min(1).max(50),
})
const employeePermanentDeleteInput = z.object({
  confirmation: z.string().trim().min(1).max(50),
  reason: z.string().trim().min(5, 'Alasan minimal 5 karakter.').max(500),
})

const registrationCorrectionEligibilitySql = `(
  es.code='INACTIVE'
  AND NOT EXISTS (SELECT 1 FROM employee_contracts c WHERE c.employee_id=e.id AND c.status<>'CANCELLED')
  AND NOT EXISTS (SELECT 1 FROM scheduled_employee_mutations sm WHERE sm.employee_id=e.id AND sm.status IN ('SCHEDULED','FAILED'))
  AND NOT EXISTS (SELECT 1 FROM scheduled_employee_status_changes sc WHERE sc.employee_id=e.id AND sc.status IN ('SCHEDULED','FAILED'))
  AND NOT EXISTS (SELECT 1 FROM attendance_records ar WHERE ar.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM attendance_scan_events ase WHERE ase.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM attendance_classification_requests acr WHERE acr.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM employee_shift_assignments esa WHERE esa.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM production_transactions pt WHERE pt.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM employee_job_assignments pja WHERE pja.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM employee_salary_histories sh WHERE sh.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM employee_daily_rate_histories dr WHERE dr.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM employee_payroll_components pc WHERE pc.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM payroll_period_manual_components pmc WHERE pmc.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM payroll_employee_results pr WHERE pr.employee_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM generated_documents gd WHERE gd.employee_id=e.id)
  AND (SELECT COUNT(*) FROM employee_employment_histories h WHERE h.employee_id=e.id)=1
  AND EXISTS (SELECT 1 FROM employee_employment_histories h WHERE h.employee_id=e.id AND h.change_type='INITIAL' AND h.effective_to IS NULL)
)`
const employeeSelect = `SELECT e.uid,e.employee_number employeeNumber,e.barcode,e.full_name fullName,e.nickname,e.is_pocokan isPocokan,e.origin_factory originFactory,et.code employeeType,es.code employeeStatus,s.code site,d.name department,p.name position,w.name workGroup,pms.uid productionModuleSectionUid,pm.uid productionModuleUid,pm.code productionModuleCode,pm.name productionModule,ps.uid productionSectionUid,ps.code productionSectionCode,ps.name productionSection,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,DATE_FORMAT(e.join_date_training,'%Y-%m-%d') joinDateTraining,DATE_FORMAT(e.join_date_borong,'%Y-%m-%d') joinDateBorong,DATE_FORMAT(e.permanent_date,'%Y-%m-%d') permanentDate,DATE_FORMAT(e.resign_date,'%Y-%m-%d') resignDate,e.resign_reason resignReason,e.gender,e.birth_place birthPlace,DATE_FORMAT(e.birth_date,'%Y-%m-%d') birthDate,e.marital_status maritalStatus,e.religion,e.education_level educationLevel,e.address,e.rtrw,e.kelurahan,e.kecamatan,e.city,e.province,e.postal_code postalCode,e.phone,e.email,e.emergency_contact_name emergencyContactName,e.emergency_contact_phone emergencyContactPhone,e.emergency_contact_relation emergencyContactRelation,e.national_id_number nationalIdNumber,e.family_card_number familyCardNumber,e.tax_number taxNumber,e.bank_name bankName,e.bank_account_number bankAccountNumber,e.bank_account_name bankAccountName,e.bpjs_health_number bpjsHealthNumber,e.bpjs_employment_number bpjsEmploymentNumber,e.notes,${registrationCorrectionEligibilitySql} canCorrectRegistration,f.uid photoUid,f.original_name photoName,f.mime_type photoMimeType,f.size_bytes photoSizeBytes,f.extension photoExtension,f.storage_path photoPath FROM employees e JOIN employee_types et ON et.id=e.employee_type_id JOIN employee_statuses es ON es.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN departments d ON d.id=e.current_department_id LEFT JOIN positions p ON p.id=e.current_position_id LEFT JOIN work_groups w ON w.id=e.current_work_group_id LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id LEFT JOIN files f ON f.id=e.photo_file_id`
const empty = (value?: string) => value?.trim() || null
function enforceSite(auth: AuthContext, site: string) { if (!auth.roles.includes('SUPER_ADMIN') && !auth.siteAccess.includes(site)) throw new ApiError(403, 'Akses site ditolak.') }
async function currentSiteAssistances(employeeUids: string[]) {
  const byUid = new Map<string, RowDataPacket>()
  if (!employeeUids.length) return byUid
  const today = businessDate()
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT e.uid employeeUid,a.uid,s.code hostSite,
    DATE_FORMAT(a.effective_from,'%Y-%m-%d') effectiveFrom,DATE_FORMAT(a.effective_to,'%Y-%m-%d') effectiveTo
    FROM employee_site_assistances a JOIN employees e ON e.id=a.employee_id JOIN sites s ON s.id=a.host_site_id
    WHERE a.status='ACTIVE' AND a.effective_from<=? AND (a.effective_to IS NULL OR a.effective_to>=?)
      AND e.uid IN (${employeeUids.map(() => '?').join(',')})`, [today, today, ...employeeUids])
  for (const { employeeUid, ...assistance } of rows) byUid.set(String(employeeUid), assistance as RowDataPacket)
  return byUid
}
function mapEmployee(row: RowDataPacket) {
  const { photoUid, photoName, photoMimeType, photoSizeBytes, photoExtension, photoPath, ...employee } = row
  return { ...employee, isPocokan: Boolean(employee.isPocokan), originFactory: employee.isPocokan ? employee.originFactory ?? null : null, notes: employeeNotesForDisplay(employee.notes), canCorrectRegistration: Boolean(employee.canCorrectRegistration), photo: photoUid ? { uid: photoUid, originalName: photoName, mimeType: photoMimeType, sizeBytes: Number(photoSizeBytes), extension: photoExtension, url: fileUrl(photoPath) } : undefined }
}
const fileUrl = (path?: string) => path ? `${env.R2_PUBLIC_BASE_URL.replace(/\/$/, '')}/${path}` : undefined
async function references(input: z.infer<typeof employeeInput> | z.infer<typeof mutationInput> | z.infer<typeof registrationCorrectionInput>, employeeStatus: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT s.id siteId,s.employee_number_prefix employeeNumberPrefix,(SELECT id FROM departments WHERE site_id=s.id AND name=? AND is_active=1 LIMIT 1) departmentId,(SELECT id FROM positions WHERE name=? AND is_active=1 LIMIT 1) positionId,(SELECT id FROM work_groups WHERE site_id=s.id AND name=? AND is_active=1 LIMIT 1) workGroupId,(SELECT id FROM employee_types WHERE code=? AND is_active=1 LIMIT 1) typeId,(SELECT id FROM employee_statuses WHERE code=? LIMIT 1) statusId FROM sites s WHERE s.code=? AND s.is_active=1 LIMIT 1`,
    [empty(input.department), empty(input.position), empty(input.workGroup), input.employeeType, employeeStatus, input.site]
  )
  if (!rows[0]?.siteId || !rows[0].typeId || !rows[0].statusId || !rows[0].employeeNumberPrefix) throw new ApiError(422, 'Referensi penempatan tidak valid.')
  if (!input.productionModuleSectionUid) throw new ApiError(422, 'Modul dan Bagian produksi wajib dipilih.')
  const [assignments] = await pool.query<RowDataPacket[]>(`SELECT pms.id FROM production_module_sections pms JOIN production_modules pm ON pm.id=pms.production_module_id JOIN production_sections ps ON ps.id=pms.production_section_id JOIN sites s ON s.id=pm.site_id WHERE pms.uid=? AND s.code=? AND pms.is_active=1 AND pm.is_active=1 AND ps.is_active=1`, [input.productionModuleSectionUid, input.site])
  if (!assignments[0]) throw new ApiError(422, 'Pasangan Modul dan Bagian tidak valid untuk site tersebut.')
  return { ...rows[0], productionModuleSectionId: assignments[0].id } as RowDataPacket
}

type ImportPreviewRow = {
  rowNumber: number
  employeeNumber?: string
  fullName?: string
  employeeType?: string
  site?: string
  valid: boolean
  issues: string[]
  input?: z.infer<typeof employeeInput>
}

async function normalizeImportEmployee(
  raw: z.infer<typeof employeeImportRowInput>,
  auth: AuthContext
) {
  enforceSite(auth, raw.site)
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT s.code site,
      d.name department,
      p.name position,
      w.name workGroup,
      pms.uid productionModuleSectionUid
     FROM sites s
     LEFT JOIN departments d ON d.site_id=s.id AND d.code=? AND d.is_active=1
     LEFT JOIN positions p ON p.code=? AND p.is_active=1
     LEFT JOIN work_groups w ON w.site_id=s.id AND w.code=? AND w.is_active=1
     LEFT JOIN production_modules pm ON pm.site_id=s.id AND pm.code=? AND pm.is_active=1
     LEFT JOIN production_sections ps ON ps.code=? AND ps.is_active=1
     LEFT JOIN production_module_sections pms ON pms.production_module_id=pm.id AND pms.production_section_id=ps.id AND pms.is_active=1
     WHERE s.code=? AND s.is_active=1
     LIMIT 1`,
    [
      raw.departmentCode ?? '__EMPTY__',
      raw.positionCode ?? '__EMPTY__',
      raw.workGroupCode ?? '__EMPTY__',
      raw.productionModuleCode ?? '__EMPTY__',
      raw.productionSectionCode ?? '__EMPTY__',
      raw.site,
    ]
  )
  const refs = rows[0]
  if (!refs) throw new ApiError(422, 'Site tidak aktif atau tidak ditemukan.')
  if (raw.departmentCode && !refs.department) throw new ApiError(422, 'Kode departemen tidak valid untuk site ini.')
  if (raw.positionCode && !refs.position) throw new ApiError(422, 'Kode jabatan tidak valid.')
  if (raw.workGroupCode && !refs.workGroup) throw new ApiError(422, 'Kode kelompok kerja tidak valid untuk site ini.')
  if (!raw.productionModuleCode || !raw.productionSectionCode) {
    throw new ApiError(422, 'Kode modul dan bagian produksi wajib diisi.')
  }
  if (!refs.productionModuleSectionUid) {
    throw new ApiError(422, 'Pasangan kode modul dan bagian produksi tidak valid untuk site ini.')
  }
  const {
    employeeNumber,
    departmentCode: _departmentCode,
    positionCode: _positionCode,
    workGroupCode: _workGroupCode,
    productionModuleCode: _productionModuleCode,
    productionSectionCode: _productionSectionCode,
    department: _department,
    position: _position,
    workGroup: _workGroup,
    ...values
  } = raw
  return {
    employeeNumber,
    input: employeeInput.parse({
      ...values,
      employeeStatus: 'INACTIVE',
      department: refs.department ?? undefined,
      position: refs.position ?? undefined,
      workGroup: refs.workGroup ?? undefined,
      productionModuleSectionUid: refs.productionModuleSectionUid,
    }),
  }
}

function issueMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => issue.message).join(' ')
  }
  return 'Data baris tidak dapat divalidasi.'
}

async function validateEmployeeImport(
  items: unknown[],
  auth: AuthContext
): Promise<ImportPreviewRow[]> {
  const rows: ImportPreviewRow[] = []
  for (const [index, item] of items.entries()) {
    const parsed = employeeImportRowInput.safeParse(item)
    const base =
      typeof item === 'object' && item ? (item as Record<string, unknown>) : {}
    const row: ImportPreviewRow = {
      rowNumber: index + 2,
      employeeNumber:
        typeof base.employeeNumber === 'string'
          ? base.employeeNumber
          : undefined,
      fullName: typeof base.fullName === 'string' ? base.fullName : undefined,
      employeeType:
        typeof base.employeeType === 'string' ? base.employeeType : undefined,
      site: typeof base.site === 'string' ? base.site : undefined,
      valid: false,
      issues: [],
    }
    if (!parsed.success) {
      row.issues = parsed.error.issues.map((issue) => issue.message)
      rows.push(row)
      continue
    }
    try {
      const normalized = await normalizeImportEmployee(parsed.data, auth)
      row.input = normalized.input
      row.employeeNumber = normalized.employeeNumber
      row.fullName = row.input.fullName
      row.employeeType = row.input.employeeType
      row.site = row.input.site
      row.valid = true
    } catch (error) {
      row.issues = [issueMessage(error)]
    }
    rows.push(row)
  }

  const markDuplicate = (
    value: string | undefined,
    field: 'nationalIdNumber' | 'email',
    message: string
  ) => {
    if (!value) return
    const matches = rows.filter(
      (row) => row.input?.[field]?.toLowerCase() === value.toLowerCase()
    )
    if (matches.length > 1)
      matches.forEach((row) => {
        row.valid = false
        row.issues.push(message)
      })
  }
  rows.forEach((row) => {
    markDuplicate(
      row.input?.nationalIdNumber,
      'nationalIdNumber',
      'NIK duplikat dalam file.'
    )
    markDuplicate(row.input?.email, 'email', 'Email duplikat dalam file.')
  })

  const employeeNumberCounts = new Map<string, number>()
  rows.forEach((row) => {
    if (!row.employeeNumber) return
    const key = row.employeeNumber.toLowerCase()
    employeeNumberCounts.set(key, (employeeNumberCounts.get(key) ?? 0) + 1)
  })
  rows.forEach((row) => {
    if (!row.employeeNumber || employeeNumberCounts.get(row.employeeNumber.toLowerCase()) === 1) return
    row.valid = false
    row.issues.push('ID karyawan duplikat dalam file.')
  })

  const employeeNumbers = [...new Set(rows.flatMap((row) => row.employeeNumber ? [row.employeeNumber] : []))]
  const nationalIds = [...new Set(rows.flatMap((row) => row.input?.nationalIdNumber ? [row.input.nationalIdNumber] : []))]
  const emails = [...new Set(rows.flatMap((row) => row.input?.email ? [row.input.email.toLowerCase()] : []))]
  if (employeeNumbers.length || nationalIds.length || emails.length) {
    const where: string[] = []
    const params: string[] = []
    if (employeeNumbers.length) { where.push(`employee_number IN (${employeeNumbers.map(() => '?').join(',')})`); params.push(...employeeNumbers) }
    if (nationalIds.length) { where.push(`national_id_number IN (${nationalIds.map(() => '?').join(',')})`); params.push(...nationalIds) }
    if (emails.length) { where.push(`email IN (${emails.map(() => '?').join(',')})`); params.push(...emails) }
    const [existing] = await pool.query<RowDataPacket[]>(`SELECT employee_number employeeNumber,national_id_number nationalIdNumber,email FROM employees WHERE ${where.join(' OR ')}`, params)
    const existingEmployeeNumbers = new Set(existing.map((row) => String(row.employeeNumber ?? '').toLowerCase()).filter(Boolean))
    const existingNiks = new Set(existing.map((row) => row.nationalIdNumber).filter(Boolean))
    const existingEmails = new Set(existing.map((row) => String(row.email ?? '').toLowerCase()).filter(Boolean))
    rows.forEach((row) => {
      if (row.employeeNumber && existingEmployeeNumbers.has(row.employeeNumber.toLowerCase())) { row.valid = false; row.issues.push('ID karyawan sudah digunakan.') }
      if (row.input?.nationalIdNumber && existingNiks.has(row.input.nationalIdNumber)) { row.valid = false; row.issues.push('NIK sudah digunakan.') }
      if (row.input?.email && existingEmails.has(row.input.email.toLowerCase())) { row.valid = false; row.issues.push('Email sudah digunakan.') }
    })
  }
  if (nationalIds.length || emails.length) {
    const where: string[] = []
    const params: string[] = []
    if (nationalIds.length) { where.push(`(kind='NIK' AND value IN (${nationalIds.map(() => '?').join(',')}))`); params.push(...nationalIds) }
    if (emails.length) { where.push(`(kind='EMAIL' AND value IN (${emails.map(() => '?').join(',')}))`); params.push(...emails) }
    const [claims] = await pool.query<RowDataPacket[]>(`SELECT kind,value FROM employee_identity_keys WHERE ${where.join(' OR ')}`, params)
    const nikClaims = new Set(claims.filter(row => row.kind === 'NIK').map(row => String(row.value)))
    const emailClaims = new Set(claims.filter(row => row.kind === 'EMAIL').map(row => String(row.value).toLowerCase()))
    rows.forEach(row => {
      if (row.input?.nationalIdNumber && nikClaims.has(row.input.nationalIdNumber)) { row.valid = false; if (!row.issues.includes('NIK sudah digunakan.')) row.issues.push('NIK sudah digunakan.') }
      if (row.input?.email && emailClaims.has(row.input.email.toLowerCase())) { row.valid = false; if (!row.issues.includes('Email sudah digunakan.')) row.issues.push('Email sudah digunakan.') }
    })
  }
  return rows
}

type MutationImportRow = { rowNumber:number; employeeNumber?:string; employeeName?:string; sourceSite?:string; targetSite?:string; effectiveFrom?:string; valid:boolean; issues:string[]; prepared?:{ employee:RowDataPacket; refs:RowDataPacket; input:z.infer<typeof mutationInput> } }

async function prepareMutationImportRow(raw:z.infer<typeof mutationImportRowInput>,reason:string,auth:AuthContext) {
  const [employees]=await pool.query<RowDataPacket[]>(`SELECT e.id,e.uid,e.employee_number employeeNumber,e.full_name employeeName,e.current_site_id currentSiteId,e.current_department_id currentDepartmentId,e.current_position_id currentPositionId,e.current_work_group_id currentWorkGroupId,e.current_production_module_section_id currentProductionModuleSectionId,e.employee_type_id employeeTypeId,e.employee_status_id employeeStatusId,s.code site,d.name department,p.name position,w.name workGroup,et.code employeeType,es.code employeeStatus,pms.uid productionModuleSectionUid,(SELECT COUNT(*) FROM employee_employment_histories h WHERE h.employee_id=e.id AND h.effective_to IS NULL) openHistoryCount,(SELECT DATE_FORMAT(MAX(h.effective_from),'%Y-%m-%d') FROM employee_employment_histories h WHERE h.employee_id=e.id AND h.effective_to IS NULL) activeHistoryFrom,(SELECT COUNT(*) FROM scheduled_employee_mutations sm WHERE sm.employee_id=e.id AND sm.status IN ('SCHEDULED','FAILED')) openMutationCount,(SELECT COUNT(*) FROM scheduled_employee_status_changes sc WHERE sc.employee_id=e.id AND sc.status IN ('SCHEDULED','FAILED')) openStatusChangeCount FROM employees e JOIN sites s ON s.id=e.current_site_id JOIN employee_types et ON et.id=e.employee_type_id JOIN employee_statuses es ON es.id=e.employee_status_id LEFT JOIN departments d ON d.id=e.current_department_id LEFT JOIN positions p ON p.id=e.current_position_id LEFT JOIN work_groups w ON w.id=e.current_work_group_id LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id WHERE e.employee_number=? LIMIT 1`,[raw.employeeNumber])
  const employee=employees[0]
  if(!employee) throw new ApiError(422,'ID karyawan tidak ditemukan.')
  enforceSite(auth,String(employee.site)); enforceSite(auth,raw.targetSite)
  if(raw.targetSite===employee.site) throw new ApiError(422,'Site tujuan harus berbeda dari site karyawan saat ini.')
  if(Number(employee.openHistoryCount)!==1||!employee.activeHistoryFrom) throw new ApiError(409,'Karyawan harus memiliki tepat satu histori penempatan aktif.')
  if(Number(employee.openMutationCount)>0) throw new ApiError(409,'Karyawan masih memiliki mutasi terjadwal yang belum diselesaikan.')
  if(Number(employee.openStatusChangeCount)>0) throw new ApiError(409,'Karyawan masih memiliki perubahan status kerja terjadwal yang belum diselesaikan.')
  const [targets]=await pool.query<RowDataPacket[]>(`SELECT s.id siteId,s.code site,d.id departmentId,d.name department,p.id positionId,w.id workGroupId,et.id typeId,es.id statusId,pms.id productionModuleSectionId,pms.uid productionModuleSectionUid FROM sites s LEFT JOIN departments d ON d.site_id=s.id AND d.code=? AND d.is_active=1 LEFT JOIN positions p ON p.name=? AND p.is_active=1 LEFT JOIN work_groups w ON w.site_id=s.id AND w.name=? AND w.is_active=1 LEFT JOIN employee_types et ON et.code=? AND et.is_active=1 LEFT JOIN employee_statuses es ON es.code=? LEFT JOIN production_modules pm ON pm.site_id=s.id AND pm.code=? AND pm.is_active=1 LEFT JOIN production_sections ps ON ps.code=? AND ps.is_active=1 LEFT JOIN production_module_sections pms ON pms.production_module_id=pm.id AND pms.production_section_id=ps.id AND pms.is_active=1 WHERE s.code=? AND s.is_active=1 LIMIT 1`,[raw.targetDepartmentCode??'__EMPTY__',employee.position??'__EMPTY__',employee.workGroup??'__EMPTY__',employee.employeeType,employee.employeeStatus,raw.targetProductionModuleCode,raw.targetProductionSectionCode,raw.targetSite])
  const refs=targets[0]
  if(!refs) throw new ApiError(422,'Site tujuan tidak aktif atau tidak ditemukan.')
  if(raw.targetDepartmentCode&&!refs.departmentId) throw new ApiError(422,'Kode departemen tidak valid untuk site tujuan.')
  if(employee.position&&!refs.positionId) throw new ApiError(422,'Jabatan karyawan tidak lagi aktif.')
  if(!refs.typeId||!refs.statusId) throw new ApiError(422,'Jenis atau status karyawan tidak lagi aktif.')
  if(!refs.productionModuleSectionId||!refs.productionModuleSectionUid) throw new ApiError(422,'Pasangan kode modul dan Bagian produksi tidak valid untuk site tujuan.')
  await resolveMutationTimeline(
    async (sql,values) => {
      const [rows]=await pool.query<RowDataPacket[]>(sql,values)
      return rows
    },
    { employeeId:Number(employee.id),employeeNumber:String(employee.employeeNumber),effectiveFrom:raw.effectiveFrom,changeType:'TRANSFER' }
  )
  await assertHistoricalMutationSafe(
    async (sql,values) => {
      const [rows]=await pool.query<RowDataPacket[]>(sql,values)
      return rows
    },
    { employeeId:Number(employee.id),employeeNumber:String(employee.employeeNumber),effectiveFrom:raw.effectiveFrom,targetSiteId:Number(refs.siteId) }
  )
  const input=mutationInput.parse({site:raw.targetSite,department:refs.department??undefined,position:employee.position??undefined,workGroup:employee.workGroup??undefined,productionModuleSectionUid:refs.productionModuleSectionUid,employeeType:employee.employeeType,effectiveFrom:raw.effectiveFrom,changeType:'TRANSFER',reason})
  validateMutationChange(input,employee)
  return {employee,refs,input}
}

async function validateMutationImport(items:unknown[],reason:string,auth:AuthContext):Promise<MutationImportRow[]> {
  const rows:MutationImportRow[]=[]
  for(const [index,item] of items.entries()) {
    const base=typeof item==='object'&&item?item as Record<string,unknown>:{}
    const parsed=mutationImportRowInput.safeParse(item)
    const row:MutationImportRow={rowNumber:index+2,employeeNumber:typeof base.employeeNumber==='string'?base.employeeNumber.trim():undefined,employeeName:typeof base.employeeName==='string'?base.employeeName.trim():undefined,targetSite:typeof base.targetSite==='string'?base.targetSite:undefined,effectiveFrom:typeof base.effectiveFrom==='string'?String(normalizeMutationImportDate(base.effectiveFrom)):undefined,valid:false,issues:[]}
    if(!parsed.success){row.issues=parsed.error.issues.map(issue=>issue.message);rows.push(row);continue}
    try{row.prepared=await prepareMutationImportRow(parsed.data,reason,auth);row.employeeNumber=String(row.prepared.employee.employeeNumber);row.employeeName=String(row.prepared.employee.employeeName);row.sourceSite=String(row.prepared.employee.site);row.targetSite=parsed.data.targetSite;row.effectiveFrom=parsed.data.effectiveFrom;row.valid=true}catch(error){row.issues=[issueMessage(error)]}
    rows.push(row)
  }
  const counts=new Map<string,number>()
  rows.forEach(row=>{const key=row.employeeNumber?.toLowerCase();if(key)counts.set(key,(counts.get(key)??0)+1)})
  rows.forEach(row=>{const key=row.employeeNumber?.toLowerCase();if(key&&counts.get(key)!==1){row.valid=false;row.issues.push('ID karyawan duplikat dalam file.')}})
  return rows
}

async function createEmployeeInTransaction(
  conn: PoolConnection,
  input: z.infer<typeof employeeInput>,
  auth: AuthContext,
  request: Request,
  employeeNumberOverride?: string,
  rehire?: { identityUid: string; previousEmployeeId: number }
) {
  enforceSite(auth, input.site)
  const refs = await references(input, 'INACTIVE')
  const nickname = await reserveEmployeeNickname(conn, Number(refs.siteId), input.fullName)
  const uid = randomUUID()
  const identityUid = rehire?.identityUid ?? uid
  await claimEmployeeIdentityKeys(conn, { identityUid, nationalIdNumber: input.nationalIdNumber, email: input.email })
  const employeeNumber = employeeNumberOverride ?? await reserveEmployeeNumber(conn, {
    siteId: Number(refs.siteId),
    prefix: String(refs.employeeNumberPrefix),
    joinDate: input.joinDate,
  })
  const pocokan = resolvePocokan(input)
  await conn.execute(`INSERT INTO employees(uid,identity_uid,previous_employee_id,employee_number,employee_type_id,employee_status_id,current_site_id,current_department_id,current_position_id,current_work_group_id,current_production_module_section_id,full_name,nickname,is_pocokan,origin_factory,national_id_number,family_card_number,gender,birth_place,birth_date,marital_status,religion,education_level,address,rtrw,kelurahan,kecamatan,city,province,postal_code,phone,email,emergency_contact_name,emergency_contact_phone,emergency_contact_relation,bank_name,bank_account_number,bank_account_name,tax_number,bpjs_health_number,bpjs_employment_number,join_date,join_date_training,join_date_borong,permanent_date,resign_date,resign_reason,photo_file_id,notes,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [uid,identityUid,rehire?.previousEmployeeId ?? null,employeeNumber,refs.typeId,refs.statusId,refs.siteId,refs.departmentId,refs.positionId,refs.workGroupId,refs.productionModuleSectionId,input.fullName,nickname,pocokan.isPocokan,pocokan.originFactory,empty(input.nationalIdNumber),empty(input.familyCardNumber),input.gender,empty(input.birthPlace),empty(input.birthDate),empty(input.maritalStatus),empty(input.religion),input.educationLevel,empty(input.address),empty(input.rtrw),empty(input.kelurahan),empty(input.kecamatan),empty(input.city),empty(input.province),empty(input.postalCode),empty(input.phone),empty(input.email),empty(input.emergencyContactName),empty(input.emergencyContactPhone),empty(input.emergencyContactRelation),empty(input.bankName),empty(input.bankAccountNumber),empty(input.bankAccountName),empty(input.taxNumber),empty(input.bpjsHealthNumber),empty(input.bpjsEmploymentNumber),input.joinDate,input.joinDateTraining ?? null,input.joinDateBorong ?? null,empty(input.permanentDate),empty(input.resignDate),empty(input.resignReason),null,employeeNoteInput(input.notes),auth.id,auth.id])
  const [created] = await conn.query<RowDataPacket[]>('SELECT id FROM employees WHERE uid=?', [uid])
  await conn.execute(`INSERT INTO employee_employment_histories(uid,employee_id,site_id,department_id,position_id,work_group_id,production_module_section_id,employee_type_id,employee_status_id,effective_from,change_type,notes,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,'INITIAL',?,?,?)`, [randomUUID(),created[0].id,refs.siteId,refs.departmentId,refs.positionId,refs.workGroupId,refs.productionModuleSectionId,refs.typeId,refs.statusId,input.joinDate,'Penempatan awal.',auth.id,auth.id])
  await writeAudit({ auth, request, siteId: refs.siteId, action: 'CREATE', table: 'employees', recordId: created[0].id, recordUid: uid, description: `Membuat karyawan ${employeeNumber}.`, afterData: resolvePocokan(input) }, conn)
  return { uid, employeeNumber }
}
async function employeeAccess(uid: string, auth: AuthContext, includePocokan = false, executor: Pick<typeof pool, 'query'> | PoolConnection = pool, lock = false) {
  const [rows] = await executor.query<RowDataPacket[]>(`SELECT e.id,e.uid,COALESCE(e.identity_uid,e.uid) identityUid,${includePocokan ? 'e.is_pocokan isPocokan,e.origin_factory originFactory,' : ''}e.employee_number employeeNumber,es.code employeeStatus,s.id siteId,s.code site,d.name department,p.name position,w.name workGroup,et.code employeeType,pms.uid productionModuleSectionUid,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,DATE_FORMAT(e.join_date_training,'%Y-%m-%d') joinDateTraining,DATE_FORMAT(e.join_date_borong,'%Y-%m-%d') joinDateBorong FROM employees e JOIN employee_statuses es ON es.id=e.employee_status_id JOIN employee_types et ON et.id=e.employee_type_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN departments d ON d.id=e.current_department_id LEFT JOIN positions p ON p.id=e.current_position_id LEFT JOIN work_groups w ON w.id=e.current_work_group_id LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id WHERE e.uid=? ${lock ? 'FOR UPDATE' : ''}`, [uid])
  if (!rows[0]) throw new ApiError(404, 'Karyawan tidak ditemukan.')
  enforceSite(auth, rows[0].site)
  return rows[0]
}
function sameValue(left?: string | null, right?: string | null) {
  // Optional form text is empty while the same absent value is NULL in SQL.
  return (left || null) === (right || null)
}
function validateMutationChange(
  input: z.infer<typeof mutationInput>,
  employee: RowDataPacket
) {
  const unchanged = (...fields: Array<'site' | 'department' | 'position' | 'employeeType' | 'workGroup' | 'productionModuleSectionUid'>) => {
    const changes = fields.some((field) => !sameValue(input[field], employee[field]))
    if (changes) throw new ApiError(422, 'Field target tidak sesuai dengan jenis perubahan yang dipilih.')
  }

  switch (input.changeType) {
    case 'TRANSFER':
      if (input.site === employee.site) throw new ApiError(422, 'Pilih site tujuan yang berbeda untuk mutasi site.')
      unchanged('position', 'employeeType', 'workGroup')
      return
    case 'PROMOTION':
    case 'DEMOTION':
      if (sameValue(input.position, employee.position)) throw new ApiError(422, 'Pilih jabatan baru untuk promosi atau demosi.')
      unchanged('site', 'department', 'employeeType', 'workGroup', 'productionModuleSectionUid')
      return
    case 'DEPARTMENT_CHANGE':
      if (sameValue(input.department, employee.department)) throw new ApiError(422, 'Pilih departemen baru.')
      unchanged('site', 'position', 'employeeType', 'workGroup', 'productionModuleSectionUid')
      return
    case 'TYPE_CHANGE':
      if (input.employeeType === employee.employeeType) throw new ApiError(422, 'Pilih jenis karyawan yang berbeda.')
      unchanged('site', 'department', 'position', 'workGroup')
      return
    case 'PRODUCTION_ASSIGNMENT_CHANGE':
      if (sameValue(input.productionModuleSectionUid, employee.productionModuleSectionUid)) throw new ApiError(422, 'Pilih Modul atau Bagian produksi yang berbeda.')
      unchanged('site', 'department', 'position', 'employeeType', 'workGroup')
      return
    default:
      return
  }
}
async function assertTypeChangeHasNoOpenContract(conn: PoolConnection, employeeId: number) {
  const [contracts] = await conn.query<RowDataPacket[]>(
    "SELECT contract_number FROM employee_contracts WHERE employee_id=? AND status IN ('DRAFT','SCHEDULED','ACTIVE') FOR UPDATE",
    [employeeId]
  )
  if (contracts[0]) throw new ApiError(409, 'Jenis karyawan tidak dapat diubah selama masih ada kontrak DRAFT, SCHEDULED, atau ACTIVE. Selesaikan kontrak tersebut terlebih dahulu.')
}
async function assertRegistrationCorrectionAllowed(conn: PoolConnection, employeeId: number) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT e.id
     FROM employees e
     JOIN employee_statuses es ON es.id=e.employee_status_id
     WHERE e.id=?
       AND ${registrationCorrectionEligibilitySql}
     FOR UPDATE`,
    [employeeId]
  )
  if (!rows[0]) throw new ApiError(409, 'Registrasi karyawan ini sudah tidak dapat dikoreksi. Gunakan proses mutasi atau lifecycle resmi.')
}
async function fileId(uid?: string) {
  if (!uid) return null
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM files WHERE uid=?', [uid])
  if (!rows[0]) throw new ApiError(422, 'File tidak ditemukan.')
  return rows[0].id as number
}
function scopeWhere(auth: AuthContext, column = 's.code') { return auth.roles.includes('SUPER_ADMIN') ? { sql: '1=1', params: [] as string[] } : { sql: `${column} IN (${auth.siteAccess.map(() => '?').join(',') || "''"})`, params: auth.siteAccess } }
const routeParam = (value: string | string[]) => Array.isArray(value) ? value[0] : value

function assertEmployeePermanentDeleteAccess(auth: AuthContext) {
  if (!auth.roles.includes('SUPER_ADMIN')) {
    throw new ApiError(403, 'Hapus permanen karyawan hanya dapat dilakukan Super Admin.')
  }
}

const employeeBatchDeletePreviewInput = z.object({
  site: z.enum(['ALL', 'KLATEN', 'JEPARA', 'SEMARANG']).default('ALL'),
  employeeType: z.enum(['ALL', 'BORONGAN', 'HARIAN', 'BULANAN', 'TRAINING']).default('ALL'),
  employeeStatus: z.enum(['ALL', 'ACTIVE', 'RESIGNED', 'INACTIVE', 'LEAVE']).default('ALL'),
  search: z.string().trim().max(150).default(''),
  page: z.number().int().min(1).max(1000000).default(1),
  pageSize: z.number().int().min(1).max(200).default(100),
}).strict()
const employeeBatchDeleteInput = z.object({
  employeeUids: z.array(z.string().uuid()).min(1).max(200)
    .refine((uids) => new Set(uids).size === uids.length, 'Karyawan pilihan tidak boleh duplikat.'),
  reason: z.string().trim().min(5).max(500),
  confirmation: z.literal('HAPUS'),
}).strict()

// Include historical placement: a transferred employee can still be selected
// by a Payroll run or Attendance finalization at their previous site.
const employeeBatchPayrollCoverageSql = `EXISTS (
  SELECT 1 FROM employees target JOIN employee_types target_type ON target_type.id=target.employee_type_id
  WHERE target.id=? AND (
    (target.current_site_id=pp.site_id AND target_type.code=pp.employee_type_code AND target.join_date<=pp.period_end)
    OR EXISTS (SELECT 1 FROM employee_employment_histories h JOIN employee_types ht ON ht.id=h.employee_type_id
      WHERE h.employee_id=target.id AND h.site_id=pp.site_id AND ht.code=pp.employee_type_code
        AND h.effective_from<=pp.period_end AND (h.effective_to IS NULL OR h.effective_to>=pp.period_start))
  ))`

async function employeeBatchProcessBlockers(executor: Pick<typeof pool, 'query'> | PoolConnection, employeeId: number, lock = false) {
  const [payroll] = await executor.query<RowDataPacket[]>(
    `SELECT pr.id FROM payroll_runs pr JOIN payroll_periods pp ON pp.id=pr.payroll_period_id
       WHERE pr.status='PROCESSING' AND ${employeeBatchPayrollCoverageSql} ${lock ? 'FOR UPDATE' : ''}`, [employeeId]
  )
  const [finalizations] = await executor.query<RowDataPacket[]>(
    `SELECT afr.id FROM attendance_daily_finalization_runs afr
       WHERE afr.status='RUNNING' AND EXISTS (SELECT 1 FROM employees target WHERE target.id=? AND (
         (target.current_site_id=afr.site_id AND target.join_date<=afr.business_date)
         OR EXISTS (SELECT 1 FROM employee_employment_histories h WHERE h.employee_id=target.id
           AND h.site_id=afr.site_id AND h.effective_from<=afr.business_date
           AND (h.effective_to IS NULL OR h.effective_to>=afr.business_date))
       )) ${lock ? 'FOR UPDATE' : ''}`,
    [employeeId]
  )
  return [
    ...(payroll.length ? ['Payroll terkait sedang diproses. Tunggu proses selesai.'] : []),
    ...(finalizations.length ? ['Finalisasi Attendance terkait sedang berjalan. Tunggu proses selesai.'] : []),
  ]
}

async function employeeBatchDeletionPreview(executor: Pick<typeof pool, 'query'> | PoolConnection, employee: EmployeeDeletionRow, lock = false) {
  const preview = employeeDeletionPreviewDto(employee, await employeeDeletionMetrics(executor, Number(employee.id)))
  preview.blockers.push(...await employeeBatchProcessBlockers(executor, Number(employee.id), lock))
  preview.canDelete = preview.blockers.length === 0
  return preview
}

type EmployeeDeletionRow = RowDataPacket & {
  id: number
  uid: string
  employeeNumber: string
  fullName: string
  siteId: number
  siteCode: string
}

type EmployeeDeletionDependency = {
  key: string
  label: string
  count: number
  action: 'DELETE' | 'UNLINK'
}

type EmployeeDeletionMetrics = Record<string, number>

const employeeDeletionAdministrativeMetrics = [
  { key: 'employmentHistories', label: 'Riwayat kekaryawanan', action: 'DELETE', sql: '(SELECT COUNT(*) FROM employee_employment_histories WHERE employee_id=?)', params: 1 },
  { key: 'scheduledMutations', label: 'Mutasi terjadwal', action: 'DELETE', sql: '(SELECT COUNT(DISTINCT mutation.id) FROM scheduled_employee_mutations mutation LEFT JOIN employee_employment_histories history ON history.id=mutation.base_history_id WHERE mutation.employee_id=? OR history.employee_id=?)', params: 2 },
  { key: 'contracts', label: 'Kontrak kerja', action: 'DELETE', sql: '(SELECT COUNT(*) FROM employee_contracts WHERE employee_id=?)', params: 1 },
  { key: 'contractLifecycleEvents', label: 'Riwayat lifecycle kontrak', action: 'DELETE', sql: '(SELECT COUNT(*) FROM employee_contract_lifecycle_events event JOIN employee_contracts contract ON contract.id=event.contract_id WHERE contract.employee_id=?)', params: 1 },
  { key: 'scheduledStatusChanges', label: 'Perubahan status terjadwal', action: 'DELETE', sql: '(SELECT COUNT(DISTINCT status_change.id) FROM scheduled_employee_status_changes status_change LEFT JOIN employee_contracts contract ON contract.id=status_change.contract_id WHERE status_change.employee_id=? OR contract.employee_id=?)', params: 2 },
  { key: 'salaryRecords', label: 'Gaji pokok dan revisi', action: 'DELETE', sql: '((SELECT COUNT(*) FROM employee_salary_histories WHERE employee_id=?) + (SELECT COUNT(*) FROM employee_salary_history_revisions revision JOIN employee_salary_histories salary ON salary.id=revision.employee_salary_history_id WHERE salary.employee_id=?))', params: 2 },
  { key: 'dailyRateRecords', label: 'Tarif harian dan revisi', action: 'DELETE', sql: '((SELECT COUNT(*) FROM employee_daily_rate_histories WHERE employee_id=?) + (SELECT COUNT(*) FROM employee_daily_rate_revisions revision JOIN employee_daily_rate_histories rate ON rate.id=revision.employee_daily_rate_history_id WHERE rate.employee_id=?))', params: 2 },
  { key: 'bpjsEnrollments', label: 'Kepesertaan BPJS dan revisi', action: 'DELETE', sql: '((SELECT COUNT(*) FROM employee_bpjs_enrollments WHERE employee_id=?) + (SELECT COUNT(*) FROM employee_bpjs_enrollment_revisions revision JOIN employee_bpjs_enrollments enrollment ON enrollment.id=revision.employee_bpjs_enrollment_id WHERE enrollment.employee_id=?))', params: 2 },
  { key: 'shiftAssignments', label: 'Penugasan shift', action: 'DELETE', sql: '(SELECT COUNT(*) FROM employee_shift_assignments WHERE employee_id=?)', params: 1 },
  { key: 'jobAssignments', label: 'Penugasan pekerjaan Produksi dan revisi', action: 'DELETE', sql: '((SELECT COUNT(*) FROM employee_job_assignments WHERE employee_id=?) + (SELECT COUNT(*) FROM employee_job_assignment_revisions revision JOIN employee_job_assignments assignment ON assignment.id=revision.employee_job_assignment_id WHERE assignment.employee_id=?))', params: 2 },
  { key: 'documents', label: 'Dokumen karyawan', action: 'DELETE', sql: '(SELECT COUNT(*) FROM employee_documents WHERE employee_id=?)', params: 1 },
  { key: 'payrollComponents', label: 'Master komponen Payroll karyawan', action: 'DELETE', sql: '(SELECT COUNT(*) FROM employee_payroll_components WHERE employee_id=?)', params: 1 },
  { key: 'recruitmentCandidates', label: 'Arsip kandidat rekrutmen', action: 'UNLINK', sql: '(SELECT COUNT(*) FROM recruitment_candidates WHERE employee_id=?)', params: 1 },
  { key: 'generatedDocuments', label: 'Dokumen hasil generate', action: 'UNLINK', sql: '(SELECT COUNT(*) FROM generated_documents WHERE employee_id=?)', params: 1 },
] as const satisfies ReadonlyArray<{
  key: string
  label: string
  action: 'DELETE' | 'UNLINK'
  sql: string
  params: number
}>

const employeeDeletionOperationalMetrics = [
  { key: 'siteAssistances', label: 'riwayat perbantuan site', sql: '(SELECT COUNT(*) FROM employee_site_assistances WHERE employee_id=?)', params: 1 },
  { key: 'rehireLinks', label: 'keterkaitan periode masuk kembali', sql: '((SELECT COUNT(*) FROM employees WHERE previous_employee_id=?) + (SELECT COUNT(*) FROM employees WHERE id=? AND previous_employee_id IS NOT NULL))', params: 2 },
  { key: 'attendanceRecords', label: 'record Attendance', sql: '(SELECT COUNT(*) FROM attendance_records WHERE employee_id=?)', params: 1 },
  { key: 'attendanceScans', label: 'scan Attendance', sql: '(SELECT COUNT(DISTINCT scan.id) FROM attendance_scan_events scan LEFT JOIN attendance_records attendance ON attendance.id=scan.attendance_record_id WHERE scan.employee_id=? OR attendance.employee_id=?)', params: 2 },
  { key: 'attendanceCorrections', label: 'koreksi Attendance', sql: '(SELECT COUNT(*) FROM attendance_corrections correction JOIN attendance_records attendance ON attendance.id=correction.attendance_record_id WHERE attendance.employee_id=?)', params: 1 },
  { key: 'attendanceClassifications', label: 'klasifikasi Attendance', sql: '((SELECT COUNT(*) FROM attendance_classification_requests WHERE employee_id=?) + (SELECT COUNT(DISTINCT detail.id) FROM attendance_classification_details detail LEFT JOIN attendance_classification_requests request ON request.id=detail.request_id WHERE detail.employee_id=? OR request.employee_id=?))', params: 3 },
  { key: 'productionTransactions', label: 'transaksi Produksi', sql: '(SELECT COUNT(*) FROM production_transactions WHERE employee_id=?)', params: 1 },
  { key: 'payrollManualComponents', label: 'komponen manual Payroll', sql: '(SELECT COUNT(*) FROM payroll_period_manual_components WHERE employee_id=?)', params: 1 },
  { key: 'payrollEmployeeResults', label: 'hasil perhitungan Payroll', sql: '(SELECT COUNT(*) FROM payroll_employee_results WHERE employee_id=?)', params: 1 },
  { key: 'payrollSettlements', label: 'settlement BPJS Payroll', sql: '(SELECT COUNT(*) FROM payroll_bpjs_monthly_settlements WHERE employee_id=?)', params: 1 },
  {
    key: 'payrollLinkedMasterFacts',
    label: 'snapshot Payroll yang merujuk master karyawan',
    sql: `(
      (SELECT COUNT(*) FROM payroll_employee_bpjs_details detail JOIN employee_bpjs_enrollments enrollment ON enrollment.id=detail.employee_bpjs_enrollment_id WHERE enrollment.employee_id=?)
      + (SELECT COUNT(*) FROM payroll_time_details detail JOIN employee_daily_rate_histories rate ON rate.id=detail.employee_daily_rate_history_id WHERE rate.employee_id=?)
      + (SELECT COUNT(*) FROM payroll_monthly_summaries summary JOIN employee_salary_histories salary ON salary.id=summary.employee_salary_history_id WHERE salary.employee_id=?)
      + (SELECT COUNT(*) FROM payroll_monthly_daily_details detail JOIN employee_salary_histories salary ON salary.id=detail.employee_salary_history_id WHERE salary.employee_id=?)
    )`,
    params: 4,
  },
] as const

async function loadEmployeeForPermanentDelete(
  executor: Pick<typeof pool, 'query'> | PoolConnection,
  employeeUid: string,
  lock = false
) {
  const [rows] = await executor.query<EmployeeDeletionRow[]>(
    `SELECT e.id,e.uid,e.employee_number employeeNumber,e.full_name fullName,
            s.id siteId,s.code siteCode
       FROM employees e
       JOIN sites s ON s.id=e.current_site_id
      WHERE e.uid=? ${lock ? 'FOR UPDATE' : ''}`,
    [employeeUid]
  )
  const employee = rows[0]
  if (!employee) throw new ApiError(404, 'Karyawan tidak ditemukan.')
  return employee
}

async function employeeDeletionMetrics(
  executor: Pick<typeof pool, 'query'> | PoolConnection,
  employeeId: number
) {
  const definitions = [
    ...employeeDeletionAdministrativeMetrics,
    ...employeeDeletionOperationalMetrics,
  ]
  const parameters = definitions.flatMap((definition) =>
    Array.from({ length: definition.params }, () => employeeId)
  )
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT ${definitions.map((definition) => `${definition.sql} ${definition.key}`).join(',\n')}`,
    parameters
  )
  const row = rows[0] ?? {}
  return Object.fromEntries(
    definitions.map((definition) => [definition.key, Number(row[definition.key] ?? 0)])
  ) as EmployeeDeletionMetrics
}

function employeeDeletionPreviewDto(
  employee: EmployeeDeletionRow,
  metrics: EmployeeDeletionMetrics
) {
  const dependencies: EmployeeDeletionDependency[] =
    employeeDeletionAdministrativeMetrics.map((definition) => ({
      key: definition.key,
      label: definition.label,
      count: metrics[definition.key] ?? 0,
      action: definition.action,
    }))
  const blockers = employeeDeletionOperationalMetrics.flatMap((definition) => {
    const count = metrics[definition.key] ?? 0
    return count > 0 ? [`Ditemukan ${count} ${definition.label}.`] : []
  })
  return {
    employee: {
      uid: employee.uid,
      employeeNumber: employee.employeeNumber,
      fullName: employee.fullName,
      site: employee.siteCode,
    },
    canDelete: blockers.length === 0,
    blockers,
    dependencies,
    totalAffectedRecords:
      1 + dependencies.reduce((total, dependency) => total + dependency.count, 0),
  }
}

async function deleteEmployeeAdministrativeData(
  conn: PoolConnection,
  employeeId: number,
  actorUserId: number
) {
  const [assistanceHistory] = await conn.query<RowDataPacket[]>('SELECT id FROM employee_site_assistances WHERE employee_id=? LIMIT 1', [employeeId])
  if (assistanceHistory.length) throw new ApiError(409, 'Karyawan memiliki riwayat perbantuan site dan tidak dapat dihapus permanen.')
  const execute = async (
    sql: string,
    params: Array<string | number | null> = [employeeId]
  ) => {
    const [result] = await conn.execute<ResultSetHeader>(sql, params)
    return result.affectedRows
  }

  await conn.execute(
    `DELETE keys_table FROM employee_identity_keys keys_table
      JOIN employees e ON COALESCE(e.identity_uid,e.uid)=keys_table.identity_uid
     WHERE e.id=? AND e.previous_employee_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM employees child WHERE child.previous_employee_id=e.id)`, [employeeId]
  )

  const unlinkedRecords =
    (await execute(
      'UPDATE recruitment_candidates SET employee_id=NULL,updated_by=? WHERE employee_id=?',
      [actorUserId, employeeId]
    )) +
    (await execute(
      'UPDATE generated_documents SET employee_id=NULL,updated_by=? WHERE employee_id=?',
      [actorUserId, employeeId]
    ))

  let deletedRecords = 0
  deletedRecords += await execute(
    `DELETE status_change
       FROM scheduled_employee_status_changes status_change
       LEFT JOIN employee_contracts contract ON contract.id=status_change.contract_id
      WHERE status_change.employee_id=? OR contract.employee_id=?`,
    [employeeId, employeeId]
  )
  deletedRecords += await execute(
    `DELETE event
       FROM employee_contract_lifecycle_events event
       JOIN employee_contracts contract ON contract.id=event.contract_id
      WHERE contract.employee_id=?`
  )
  deletedRecords += await execute(
    'DELETE FROM employee_contracts WHERE employee_id=?'
  )
  deletedRecords += await execute(
    `DELETE mutation
       FROM scheduled_employee_mutations mutation
       LEFT JOIN employee_employment_histories history ON history.id=mutation.base_history_id
      WHERE mutation.employee_id=? OR history.employee_id=?`,
    [employeeId, employeeId]
  )
  deletedRecords += await execute(
    'DELETE FROM employee_employment_histories WHERE employee_id=?'
  )
  deletedRecords += await execute(
    `DELETE revision
       FROM employee_job_assignment_revisions revision
       JOIN employee_job_assignments assignment ON assignment.id=revision.employee_job_assignment_id
      WHERE assignment.employee_id=?`
  )
  deletedRecords += await execute(
    'DELETE FROM employee_job_assignments WHERE employee_id=?'
  )
  deletedRecords += await execute(
    `DELETE revision
       FROM employee_salary_history_revisions revision
       JOIN employee_salary_histories salary ON salary.id=revision.employee_salary_history_id
      WHERE salary.employee_id=?`
  )
  deletedRecords += await execute(
    'DELETE FROM employee_salary_histories WHERE employee_id=?'
  )
  deletedRecords += await execute(
    `DELETE revision
       FROM employee_daily_rate_revisions revision
       JOIN employee_daily_rate_histories rate ON rate.id=revision.employee_daily_rate_history_id
      WHERE rate.employee_id=?`
  )
  deletedRecords += await execute(
    'DELETE FROM employee_daily_rate_histories WHERE employee_id=?'
  )
  deletedRecords += await execute(
    `DELETE revision
       FROM employee_bpjs_enrollment_revisions revision
       JOIN employee_bpjs_enrollments enrollment ON enrollment.id=revision.employee_bpjs_enrollment_id
      WHERE enrollment.employee_id=?`
  )
  deletedRecords += await execute(
    'DELETE FROM employee_bpjs_enrollments WHERE employee_id=?'
  )
  deletedRecords += await execute(
    'DELETE FROM employee_shift_assignments WHERE employee_id=?'
  )
  deletedRecords += await execute(
    'DELETE FROM employee_payroll_components WHERE employee_id=?'
  )
  deletedRecords += await execute(
    'DELETE FROM employee_documents WHERE employee_id=?'
  )

  return { deletedRecords, unlinkedRecords }
}

function assertContractPrintEligible(employeeType: string, contractType: string, termsJson?: unknown) {
  if ((employeeType !== 'BORONGAN' && !transitionMetadata(termsJson)) || contractType !== 'PKWT') {
    throw new ApiError(422, 'Cetak template tahap ini hanya tersedia untuk karyawan Borongan dengan kontrak PKWT.')
  }
}

function settingObject(value: unknown, label: string) {
  let parsed = value
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed) } catch { throw new ApiError(422, `${label} pada Pengaturan Sistem tidak valid.`) }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ApiError(422, `${label} pada Pengaturan Sistem tidak valid.`)
  }
  return parsed as Record<string, unknown>
}

function requiredSettingText(
  setting: Record<string, unknown>,
  field: string,
  label: string
) {
  const value = String(setting[field] ?? '').trim()
  if (!value)
    throw new ApiError(422, `${label} pada Pengaturan Sistem belum diisi.`)
  return value
}

async function ensureContractPrintSnapshot(
  conn: PoolConnection,
  auth: AuthContext,
  request: Request,
  uid: string
) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT c.id,c.uid,c.contract_number contractNumber,DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,DATE_FORMAT(c.signed_date,'%Y-%m-%d') signedDate,c.terms_json termsJson,ct.code contractType,et.code employeeType,e.id employeeId,e.full_name fullName,e.employee_number employeeNumber,e.national_id_number nationalIdNumber,e.birth_place birthPlace,DATE_FORMAT(e.birth_date,'%Y-%m-%d') birthDate,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,e.address,e.rtrw,e.kelurahan,e.kecamatan,e.city,e.province,s.code currentSite FROM employee_contracts c JOIN contract_types ct ON ct.id=c.contract_type_id JOIN employees e ON e.id=c.employee_id JOIN employee_types et ON et.id=e.employee_type_id JOIN sites s ON s.id=e.current_site_id WHERE c.uid=? FOR UPDATE`,
    [uid]
  )
  const c = rows[0]
  if (!c) throw new ApiError(404, 'Kontrak tidak ditemukan.')
  enforceSite(auth, c.currentSite)
  assertContractPrintEligible(c.employeeType, c.contractType, c.termsJson)
  const terms =
    typeof c.termsJson === 'string'
      ? JSON.parse(c.termsJson || '{}')
      : (c.termsJson ?? {})
  if (terms.contractPrintV2?.version === 'PKWT_PRODUCTION_SECTION_V2')
    return terms.contractPrintV2
  if (!c.nationalIdNumber || !c.address)
    throw new ApiError(
      422,
      `NIK dan alamat karyawan wajib tersedia sebelum kontrak ${c.contractNumber} dicetak.`
    )
  const projected = c.employeeType === 'TRAINING' && transitionMetadata(c.termsJson)
    ? await resolveScheduledTrainingTransition(conn, Number(c.employeeId), String(c.startDate))
    : undefined
  const [history] = projected ? await conn.query<RowDataPacket[]>(
    `SELECT s.id siteId,s.name siteName,p.name positionName,pm.name productionModuleName,
      ps.code productionSectionCode,ps.name productionSectionName
      FROM sites s LEFT JOIN positions p ON p.id=?
      LEFT JOIN production_module_sections pms ON pms.id=?
      LEFT JOIN production_modules pm ON pm.id=pms.production_module_id
      LEFT JOIN production_sections ps ON ps.id=pms.production_section_id WHERE s.id=?`,
    [projected.positionId, projected.productionModuleSectionId, projected.siteId]
  ) : await conn.query<RowDataPacket[]>(
    `SELECT s.id siteId,s.name siteName,p.name positionName,pm.name productionModuleName,ps.code productionSectionCode,ps.name productionSectionName FROM employee_employment_histories h JOIN sites s ON s.id=h.site_id LEFT JOIN positions p ON p.id=h.position_id LEFT JOIN production_module_sections pms ON pms.id=h.production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id WHERE h.employee_id=? AND h.effective_from<=? AND (h.effective_to IS NULL OR h.effective_to>=?) ORDER BY h.effective_from DESC,h.id DESC LIMIT 1`,
    [c.employeeId, c.startDate, c.startDate]
  )
  const employment = history[0]
  if (!employment?.positionName)
    throw new ApiError(
      422,
      `Jabatan karyawan pada tanggal mulai kontrak ${c.contractNumber} wajib tersedia sebelum kontrak dicetak.`
    )
  if (!employment.productionSectionCode || !employment.productionSectionName)
    throw new ApiError(
      422,
      `Bagian produksi karyawan pada tanggal mulai kontrak ${c.contractNumber} wajib tersedia sebelum kontrak dicetak.`
    )

  const targetSettingKey = `contract.pkwt.target.${employment.productionSectionCode}`
  const [settingRows] = await conn.query<RowDataPacket[]>(
    `SELECT site_id siteId,setting_key settingKey,setting_value settingValue
     FROM system_settings
     WHERE (site_id IS NULL AND setting_key IN ('company.profile','contract.pkwt.first_party'))
        OR (site_id=? AND setting_key=?)`,
    [employment.siteId, targetSettingKey]
  )
  const firstPartyRow = settingRows.find((row) => row.settingKey === 'contract.pkwt.first_party' && row.siteId === null)
  const companyProfileRow = settingRows.find((row) => row.settingKey === 'company.profile' && row.siteId === null)
  const targetRow = settingRows.find((row) => row.settingKey === targetSettingKey && Number(row.siteId) === Number(employment.siteId))
  if (!firstPartyRow) throw new ApiError(422, 'Pengaturan pihak pertama kontrak PKWT belum tersedia. Jalankan migration pengaturan template PKWT.')
  if (!targetRow) throw new ApiError(422, `Target kerja untuk bagian ${employment.productionSectionName} di site ${employment.siteName} belum tersedia pada Pengaturan Sistem.`)

  const firstParty = settingObject(firstPartyRow.settingValue, 'Identitas pihak pertama')
  const companyProfile = companyProfileRow
    ? settingObject(companyProfileRow.settingValue, 'Profil perusahaan')
    : firstParty
  const target = settingObject(targetRow.settingValue, `Target kerja ${employment.productionSectionName}`)
  const targetValue = Number(target.value)
  if (!Number.isFinite(targetValue) || targetValue <= 0) throw new ApiError(422, `Angka target kerja ${employment.productionSectionName} pada Pengaturan Sistem harus lebih dari 0.`)
  const address = [c.address, c.rtrw && `RT/RW ${c.rtrw}`, c.kelurahan, c.kecamatan, c.city, c.province].filter(Boolean).join(', ')
  const snapshot = {
    version: 'PKWT_PRODUCTION_SECTION_V2',
    generatedAt: new Date().toISOString(),
    contract: { uid: c.uid, number: c.contractNumber, type: c.contractType, startDate: c.startDate, endDate: c.endDate, signedDate: c.signedDate },
    company: {
      name: requiredSettingText(companyProfile, 'companyName', 'Nama perusahaan'),
      headOfficeAddress: requiredSettingText(
        companyProfile,
        companyProfileRow ? 'legalAddress' : 'headOfficeAddress',
        'Alamat kantor pusat'
      ),
      director: {
        name: requiredSettingText(firstParty, 'directorName', 'Nama direktur'),
        title: requiredSettingText(firstParty, 'directorTitle', 'Jabatan direktur'),
      },
    },
    employee: { name: c.fullName, employeeNumber: c.employeeNumber, nationalIdNumber: c.nationalIdNumber, birthPlace: c.birthPlace, birthDate: c.birthDate, address, joinDate: c.joinDate, position: employment.positionName },
    employment: { site: employment.siteName, productionModule: employment.productionModuleName, productionSection: { code: employment.productionSectionCode, name: employment.productionSectionName } },
    target: { value: targetValue, unit: requiredSettingText(target, 'unit', `Satuan target kerja ${employment.productionSectionName}`) },
  }
  await conn.execute('UPDATE employee_contracts SET terms_json=?,updated_by=? WHERE id=?', [JSON.stringify({ ...terms, contractPrintV2: snapshot }), auth.id, c.id])
  await writeAudit({ auth, request, siteId: employment.siteId, action: 'GENERATE', table: 'employee_contracts', recordId: c.id, recordUid: uid, description: `Membuat snapshot cetak kontrak PKWT versi 2 ${c.contractNumber}.` }, conn)
  return snapshot
}

const scheduledMutationSelect = `SELECT sm.uid,sm.status,sm.change_type changeType,DATE_FORMAT(sm.effective_from,'%Y-%m-%d') effectiveFrom,sm.reference_number referenceNumber,sm.reason,sm.notes,sm.failure_reason failureReason,DATE_FORMAT(sm.applied_at,'%Y-%m-%dT%H:%i:%s') appliedAt,e.uid employeeUid,e.employee_number employeeNumber,e.full_name employeeName,sourceSite.code sourceSite,targetSite.code site,targetDepartment.name department,targetPosition.name position,targetWorkGroup.name workGroup,targetType.code employeeType,sourceType.code sourceEmployeeType,targetMapping.uid productionModuleSectionUid,targetModule.uid productionModuleUid,targetModule.name productionModule,targetSection.uid productionSectionUid,targetSection.name productionSection FROM scheduled_employee_mutations sm JOIN employees e ON e.id=sm.employee_id JOIN sites sourceSite ON sourceSite.id=e.current_site_id JOIN sites targetSite ON targetSite.id=sm.target_site_id LEFT JOIN departments targetDepartment ON targetDepartment.id=sm.target_department_id LEFT JOIN positions targetPosition ON targetPosition.id=sm.target_position_id LEFT JOIN work_groups targetWorkGroup ON targetWorkGroup.id=sm.target_work_group_id JOIN employee_types sourceType ON sourceType.id=e.employee_type_id JOIN employee_types targetType ON targetType.id=sm.target_employee_type_id LEFT JOIN production_module_sections targetMapping ON targetMapping.id=sm.target_production_module_section_id LEFT JOIN production_modules targetModule ON targetModule.id=targetMapping.production_module_id LEFT JOIN production_sections targetSection ON targetSection.id=targetMapping.production_section_id`

export const employeesRouter = Router()
employeesRouter.use(authenticate)
employeesRouter.use(employeeExportRouter)
employeesRouter.use(employeeSiteAssistancesRouter)
employeesRouter.use(employeeLegacyCopyRouter)
employeesRouter.use(employeeIdCardsRouter)
employeesRouter.use(employeeSummaryRouter)

employeesRouter.get('/lookups', requirePermission('employees.view'), async (_req, res, next) => {
  try {
    const auth = res.locals.auth as AuthContext
    const scope = scopeWhere(auth)
    const [sites] = await pool.query(`SELECT uid,code,name,employee_number_prefix employeeNumberPrefix FROM sites WHERE is_active=1 AND ${scope.sql}`, scope.params)
    const [departments] = await pool.query(`SELECT d.uid,d.code,d.name,s.code siteCode FROM departments d JOIN sites s ON s.id=d.site_id WHERE d.is_active=1 AND ${scope.sql}`, scope.params)
    const [positions] = await pool.query('SELECT uid,code,name FROM positions WHERE is_active=1')
    const [workGroups] = await pool.query(`SELECT w.uid,w.code,w.name,s.code siteCode FROM work_groups w JOIN sites s ON s.id=w.site_id WHERE w.is_active=1 AND ${scope.sql}`, scope.params)
    const [productionModules] = await pool.query(`SELECT pm.uid,pm.code,pm.name,s.code siteCode FROM production_modules pm JOIN sites s ON s.id=pm.site_id WHERE pm.is_active=1 AND ${scope.sql} ORDER BY pm.name`, scope.params)
    const [productionModuleSections] = await pool.query(`SELECT pms.uid,pms.is_active isActive,pm.uid moduleUid,ps.uid sectionUid,ps.code sectionCode,ps.name sectionName,s.code siteCode FROM production_module_sections pms JOIN production_modules pm ON pm.id=pms.production_module_id JOIN production_sections ps ON ps.id=pms.production_section_id JOIN sites s ON s.id=pm.site_id WHERE pms.is_active=1 AND pm.is_active=1 AND ps.is_active=1 AND ${scope.sql} ORDER BY pm.name,ps.name`, scope.params)
    const [contractTypes] = await pool.query('SELECT uid,code,name FROM contract_types WHERE is_active=1 ORDER BY id ASC')
    res.json({ sites, departments, positions, workGroups, productionModules, productionModuleSections, contractTypes })
  } catch (error) { next(error) }
})

employeesRouter.get('/', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1)); const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 50)))
    const where = ['1=1']; const values: unknown[] = []; const query = String(req.query.query ?? '')
    const addList = (field: string, raw: unknown) => { const list = String(raw ?? '').split(',').filter(Boolean); if (list.length) { where.push(`${field} IN (${list.map(() => '?').join(',')})`); values.push(...list) } }
    if (query) { where.push('(e.full_name LIKE ? OR e.nickname LIKE ? OR e.employee_number LIKE ? OR e.barcode LIKE ?)'); values.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`) }
    addList('s.code', req.query.site); addList('et.code', req.query.employeeType); addList('es.code', req.query.employeeStatus)
    const pocokan = pocokanFilter.parse(req.query.isPocokan)
    if (pocokan.length === 1) { where.push('e.is_pocokan=?'); values.push(pocokan[0] === 'true' ? 1 : 0) }
    addList('pm.uid', req.query.productionModule); addList('ps.uid', req.query.productionSection)
    const scoped = scopeWhere(res.locals.auth as AuthContext); where.push(scoped.sql); values.push(...scoped.params)
    const clause = where.join(' AND ')
    const [count] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) total FROM employees e JOIN employee_types et ON et.id=e.employee_type_id JOIN employee_statuses es ON es.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id WHERE ${clause}`, values)
    const [rows] = await pool.query<RowDataPacket[]>(`${employeeSelect} WHERE ${clause} ORDER BY e.created_at DESC, e.id DESC LIMIT ? OFFSET ?`, [...values, pageSize, (page - 1) * pageSize])
    // Enrich only this page in one query; do not fetch contracts per row or
    // join one-to-many histories into the paginated employee/count queries.
    const contractsByEmployee = new Map<string, RowDataPacket>()
    if (rows.length) {
      const today = businessDate()
      const [contracts] = await pool.query<RowDataPacket[]>(
        `SELECT e.uid employeeUid,c.uid,c.contract_number contractNumber,ct.code contractType,
          DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate
         FROM employees e JOIN employee_contracts c ON c.id=(
           SELECT candidate.id FROM employee_contracts candidate
           WHERE candidate.employee_id=e.id AND candidate.status<>'CANCELLED'
           ORDER BY (candidate.status='ACTIVE' AND candidate.start_date<=?
             AND (candidate.end_date IS NULL OR candidate.end_date>=?)) DESC,
             candidate.start_date DESC,candidate.id DESC LIMIT 1
         ) JOIN contract_types ct ON ct.id=c.contract_type_id
         WHERE e.uid IN (${rows.map(() => '?').join(',')})`,
        [today, today, ...rows.map((row) => row.uid)]
      )
      for (const { employeeUid, ...contract } of contracts) contractsByEmployee.set(employeeUid, contract as RowDataPacket)
    }
    const assistancesByEmployee = await currentSiteAssistances(rows.map(row => String(row.uid)))
    res.json({ items: rows.map((row) => ({ ...mapEmployee(row), assistance: assistancesByEmployee.get(String(row.uid)) ?? null, contractSummary: contractsByEmployee.get(row.uid) })), total: Number(count[0].total), page, pageSize })
  } catch (error) { next(error) }
})

employeesRouter.get(
  '/onboarding-readiness',
  requirePermission('employees.view'),
  async (_req, res, next) => {
    try {
      const today = businessDate()
      const scoped = scopeWhere(res.locals.auth as AuthContext)
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT readiness.*
           FROM (
             SELECT e.uid employeeUid,e.employee_number employeeNumber,
                    e.full_name fullName,s.code site,et.code employeeType,
                    e.resign_date resignDate,
                    es.code employeeStatus,es.allows_attendance allowsAttendance,
                    es.allows_production allowsProduction,
                    ps.uid productionSectionUid,ps.code productionSectionCode,
                    ps.name productionSectionName,
                    pending.uid contractUid,pending.contract_number contractNumber,
                    DATE_FORMAT(pending.start_date,'%Y-%m-%d') contractStartDate,
                    (SELECT DATE_FORMAT(active_contract.start_date,'%Y-%m-%d')
                       FROM employee_contracts active_contract
                      WHERE active_contract.employee_id=e.id
                        AND active_contract.status='ACTIVE'
                      ORDER BY active_contract.start_date DESC,
                               active_contract.id DESC
                      LIMIT 1) activeContractStartDate,
                    (SELECT DATE_FORMAT(previous_contract.end_date,'%Y-%m-%d')
                       FROM employee_contracts previous_contract
                      WHERE previous_contract.employee_id=e.id
                        AND previous_contract.status IN ('EXPIRED','TERMINATED')
                        AND previous_contract.end_date IS NOT NULL
                      ORDER BY previous_contract.end_date DESC,previous_contract.id DESC
                      LIMIT 1) previousContractEndDate,
                    (SELECT DATE_FORMAT(eligible_history.effective_from,'%Y-%m-%d')
                       FROM employee_employment_histories eligible_history
                       JOIN employee_statuses eligible_status
                         ON eligible_status.id=eligible_history.employee_status_id
                        AND eligible_status.allows_production=1
                       JOIN employee_types eligible_type
                         ON eligible_type.id=eligible_history.employee_type_id
                        AND eligible_type.code IN ('BORONGAN','TRAINING')
                      WHERE eligible_history.employee_id=e.id
                        AND eligible_history.site_id=e.current_site_id
                        AND eligible_history.effective_from<=?
                        AND (eligible_history.effective_to IS NULL
                             OR eligible_history.effective_to>=?)
                      ORDER BY eligible_history.effective_from DESC,
                               eligible_history.id DESC
                      LIMIT 1) productionAssignmentEligibleFrom,
                    (SELECT DATE_FORMAT(active_contract.end_date,'%Y-%m-%d')
                       FROM employee_contracts active_contract
                      WHERE active_contract.employee_id=e.id
                        AND active_contract.status='ACTIVE'
                        AND active_contract.start_date<=?
                        AND (active_contract.end_date IS NULL
                             OR active_contract.end_date>=?)
                      ORDER BY active_contract.start_date DESC,
                               active_contract.id DESC
                      LIMIT 1) productionAssignmentEligibleTo,
                    (SELECT COUNT(*) FROM employee_shift_assignments shift_assignment
                      WHERE shift_assignment.employee_id=e.id
                        AND shift_assignment.effective_from<=?
                        AND (shift_assignment.effective_to IS NULL
                             OR shift_assignment.effective_to>=?)) shiftAssignmentCount,
                    (SELECT COUNT(*) FROM employee_job_assignments primary_assignment
                      WHERE primary_assignment.employee_id=e.id
                        AND primary_assignment.site_id=e.current_site_id
                        AND primary_assignment.status='ACTIVE'
                        AND primary_assignment.is_primary=1
                        AND primary_assignment.effective_from<=?
                        AND (primary_assignment.effective_to IS NULL
                             OR primary_assignment.effective_to>=?)) primaryAssignmentCount,
                    (SELECT job.uid FROM employee_job_assignments primary_assignment
                       JOIN production_jobs job ON job.id=primary_assignment.production_job_id
                      WHERE primary_assignment.employee_id=e.id
                        AND primary_assignment.site_id=e.current_site_id
                        AND primary_assignment.status='ACTIVE'
                        AND primary_assignment.is_primary=1
                        AND primary_assignment.effective_from<=?
                        AND (primary_assignment.effective_to IS NULL
                             OR primary_assignment.effective_to>=?)
                      ORDER BY primary_assignment.id DESC LIMIT 1) primaryJobUid,
                    (SELECT job.code FROM employee_job_assignments primary_assignment
                       JOIN production_jobs job ON job.id=primary_assignment.production_job_id
                      WHERE primary_assignment.employee_id=e.id
                        AND primary_assignment.site_id=e.current_site_id
                        AND primary_assignment.status='ACTIVE'
                        AND primary_assignment.is_primary=1
                        AND primary_assignment.effective_from<=?
                        AND (primary_assignment.effective_to IS NULL
                             OR primary_assignment.effective_to>=?)
                      ORDER BY primary_assignment.id DESC LIMIT 1) primaryJobCode,
                    (SELECT job.name FROM employee_job_assignments primary_assignment
                       JOIN production_jobs job ON job.id=primary_assignment.production_job_id
                      WHERE primary_assignment.employee_id=e.id
                        AND primary_assignment.site_id=e.current_site_id
                        AND primary_assignment.status='ACTIVE'
                        AND primary_assignment.is_primary=1
                        AND primary_assignment.effective_from<=?
                        AND (primary_assignment.effective_to IS NULL
                             OR primary_assignment.effective_to>=?)
                      ORDER BY primary_assignment.id DESC LIMIT 1) primaryJobName,
                    (SELECT COUNT(*) FROM employee_job_assignments primary_assignment
                       JOIN production_jobs active_job
                         ON active_job.id=primary_assignment.production_job_id
                        AND active_job.is_active=1
                       JOIN production_job_rates rate
                         ON rate.site_id=primary_assignment.site_id
                        AND rate.production_job_id=primary_assignment.production_job_id
                        AND rate.status='ACTIVE' AND rate.effective_from<=?
                        AND (rate.effective_to IS NULL OR rate.effective_to>=?)
                       JOIN work_units active_unit
                         ON active_unit.id=rate.unit_id AND active_unit.is_active=1
                      WHERE primary_assignment.employee_id=e.id
                        AND primary_assignment.site_id=e.current_site_id
                        AND primary_assignment.status='ACTIVE'
                        AND primary_assignment.is_primary=1
                        AND primary_assignment.effective_from<=?
                        AND (primary_assignment.effective_to IS NULL
                             OR primary_assignment.effective_to>=?)) primaryActiveRateCount
               FROM employees e
               JOIN employee_types et ON et.id=e.employee_type_id
               JOIN employee_statuses es ON es.id=e.employee_status_id
               JOIN sites s ON s.id=e.current_site_id
               LEFT JOIN production_module_sections pms
                 ON pms.id=e.current_production_module_section_id
               LEFT JOIN production_sections ps ON ps.id=pms.production_section_id
               LEFT JOIN employee_contracts pending
                 ON pending.id=(SELECT candidate.id
                   FROM employee_contracts candidate
                  WHERE candidate.employee_id=e.id
                    AND candidate.status IN ('DRAFT','SCHEDULED')
                  ORDER BY (candidate.start_date<=?) DESC,
                           candidate.start_date ASC,candidate.id DESC
                  LIMIT 1)
              WHERE ${scoped.sql} AND ${actionableEmployeeSql()}
           ) readiness
          WHERE (
            (readiness.employeeStatus='INACTIVE' AND readiness.resignDate IS NULL AND (
              readiness.contractUid IS NOT NULL
              OR NOT EXISTS(SELECT 1 FROM employee_contracts existing
                JOIN employees existing_employee ON existing_employee.id=existing.employee_id
                WHERE existing_employee.uid=readiness.employeeUid
                  AND existing.status<>'CANCELLED')
            ))
            OR
            (readiness.employeeStatus='ACTIVE' AND (
              (readiness.allowsAttendance=1 AND readiness.shiftAssignmentCount=0)
              OR
              (readiness.allowsProduction=1
                AND readiness.employeeType IN ('BORONGAN','TRAINING')
                AND readiness.shiftAssignmentCount>0
                AND (readiness.primaryAssignmentCount<>1
                     OR readiness.primaryActiveRateCount<>1))
            ))
          )
          ORDER BY readiness.employeeUid
          LIMIT 500`,
        [
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          today,
          ...scoped.params,
        ]
      )
      const items = rows.map((row) => {
        const employeeStatus = String(row.employeeStatus)
        const contractStartDate = row.contractStartDate
          ? String(row.contractStartDate)
          : row.activeContractStartDate
            ? String(row.activeContractStartDate)
            : undefined
        const primaryAssignmentCount = Number(row.primaryAssignmentCount ?? 0)
        const primaryActiveRateCount = Number(row.primaryActiveRateCount ?? 0)
        const stage =
          employeeStatus === 'ACTIVE' && Number(row.shiftAssignmentCount) === 0
            ? ('NEEDS_SHIFT' as const)
            : employeeStatus === 'ACTIVE' && primaryAssignmentCount === 0
              ? ('NEEDS_PRODUCTION_ASSIGNMENT' as const)
              : employeeStatus === 'ACTIVE' && primaryAssignmentCount > 1
                ? ('PRODUCTION_ASSIGNMENT_CONFLICT' as const)
                : employeeStatus === 'ACTIVE' && primaryActiveRateCount !== 1
                  ? ('MISSING_PRODUCTION_RATE' as const)
            : row.contractUid && contractStartDate && contractStartDate <= today
              ? ('NEEDS_ACTIVATION' as const)
              : row.contractUid
                ? ('WAITING_START' as const)
                : ('NEEDS_CONTRACT' as const)
        return {
          employeeUid: String(row.employeeUid),
          employeeNumber: String(row.employeeNumber),
          fullName: String(row.fullName),
          site: String(row.site),
          employeeType: String(row.employeeType),
          stage,
          contractUid: row.contractUid ? String(row.contractUid) : undefined,
          contractNumber: row.contractNumber
            ? String(row.contractNumber)
            : undefined,
          contractStartDate,
          previousContractEndDate: row.previousContractEndDate
            ? String(row.previousContractEndDate)
            : undefined,
          productionAssignmentEligibleFrom:
            row.productionAssignmentEligibleFrom
              ? String(row.productionAssignmentEligibleFrom)
              : undefined,
          productionAssignmentEligibleTo: row.productionAssignmentEligibleTo
            ? String(row.productionAssignmentEligibleTo)
            : undefined,
          productionSectionUid: row.productionSectionUid
            ? String(row.productionSectionUid)
            : undefined,
          productionSectionCode: row.productionSectionCode
            ? String(row.productionSectionCode)
            : undefined,
          productionSectionName: row.productionSectionName
            ? String(row.productionSectionName)
            : undefined,
          primaryJobUid: row.primaryJobUid
            ? String(row.primaryJobUid)
            : undefined,
          primaryJobCode: row.primaryJobCode
            ? String(row.primaryJobCode)
            : undefined,
          primaryJobName: row.primaryJobName
            ? String(row.primaryJobName)
            : undefined,
          canContinue: stage !== 'WAITING_START',
        }
      })
      res.json({
        items,
        total: items.length,
        counts: {
          needsContract: items.filter(
            (item) => item.stage === 'NEEDS_CONTRACT'
          ).length,
          needsActivation: items.filter(
            (item) => item.stage === 'NEEDS_ACTIVATION'
          ).length,
          needsShift: items.filter((item) => item.stage === 'NEEDS_SHIFT')
            .length,
          needsProductionAssignment: items.filter(
            (item) => item.stage === 'NEEDS_PRODUCTION_ASSIGNMENT'
          ).length,
          missingProductionRate: items.filter(
            (item) => item.stage === 'MISSING_PRODUCTION_RATE'
          ).length,
          productionAssignmentConflict: items.filter(
            (item) => item.stage === 'PRODUCTION_ASSIGNMENT_CONFLICT'
          ).length,
          waitingStart: items.filter((item) => item.stage === 'WAITING_START')
            .length,
        },
      })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.get(
  '/histories',
  requirePermission('employees.view'),
  async (req, res, next) => {
  try {
      const page = Math.max(1, Number(req.query.page ?? 1))
      const pageSize = Math.min(
        500,
        Math.max(1, Number(req.query.pageSize ?? 50))
      )
      const where = ['1=1']
      const values: unknown[] = []
      const query = String(req.query.query ?? '')
      const addList = (field: string, raw: unknown) => {
        const list = String(raw ?? '')
          .split(',')
          .filter(Boolean)
        if (list.length) {
          where.push(`${field} IN (${list.map(() => '?').join(',')})`)
          values.push(...list)
        }
      }
      if (query) {
        where.push(
          '(e.full_name LIKE ? OR e.employee_number LIKE ? OR p.name LIKE ?)'
        )
        values.push(`%${query}%`, `%${query}%`, `%${query}%`)
      }
      addList('s.code', req.query.site)
      addList('h.change_type', req.query.changeType)
      const scoped = scopeWhere(res.locals.auth as AuthContext)
      where.push(scoped.sql)
      values.push(...scoped.params)
    const clause = where.join(' AND ')
    const from = `FROM employee_employment_histories h JOIN employees e ON e.id=h.employee_id JOIN sites s ON s.id=h.site_id LEFT JOIN departments d ON d.id=h.department_id LEFT JOIN positions p ON p.id=h.position_id LEFT JOIN work_groups w ON w.id=h.work_group_id LEFT JOIN production_module_sections pms ON pms.id=h.production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id JOIN employee_types et ON et.id=h.employee_type_id JOIN employee_statuses es ON es.id=h.employee_status_id`
      const [count] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) total ${from} WHERE ${clause}`,
        values
      )
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT h.uid,e.uid employeeUid,e.full_name employeeName,e.employee_number employeeNumber,s.code site,d.name department,p.name position,w.name workGroup,pm.uid productionModuleUid,pm.name productionModule,ps.uid productionSectionUid,ps.name productionSection,et.code employeeType,es.code employeeStatus,DATE_FORMAT(h.effective_from,'%Y-%m-%d') effectiveFrom,DATE_FORMAT(h.effective_to,'%Y-%m-%d') effectiveTo,h.change_type changeType,h.reference_number referenceNumber,h.reason,h.notes,
                (h.effective_to IS NULL AND h.change_type IN ('TRANSFER','PROMOTION','DEMOTION','TYPE_CHANGE','DEPARTMENT_CHANGE','GROUP_CHANGE','PRODUCTION_ASSIGNMENT_CHANGE','OTHER') AND h.id=(SELECT MAX(latest.id) FROM employee_employment_histories latest WHERE latest.employee_id=h.employee_id)) canDelete
           ${from} WHERE ${clause} ORDER BY h.effective_from DESC,h.id DESC LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize]
      )
    res.json({ items: rows, total: Number(count[0].total), page, pageSize })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.get(
  '/scheduled-mutations',
  requirePermission('employees.view'),
  async (req, res, next) => {
  try {
      const page = Math.max(1, Number(req.query.page ?? 1))
      const pageSize = Math.min(
        500,
        Math.max(1, Number(req.query.pageSize ?? 50))
      )
      const where = ['1=1']
      const values: unknown[] = []
      const query = String(req.query.query ?? '')
      if (query) {
        where.push(
          '(e.full_name LIKE ? OR e.employee_number LIKE ? OR targetPosition.name LIKE ?)'
        )
        values.push(`%${query}%`, `%${query}%`, `%${query}%`)
      }
      const sites = String(req.query.site ?? '')
        .split(',')
        .filter(Boolean)
      if (sites.length) {
        where.push(`targetSite.code IN (${sites.map(() => '?').join(',')})`)
        values.push(...sites)
      }
      const statuses = String(req.query.status ?? '')
        .split(',')
        .filter(Boolean)
      if (statuses.length) {
        where.push(`sm.status IN (${statuses.map(() => '?').join(',')})`)
        values.push(...statuses)
      }
      const scoped = scopeWhere(
        res.locals.auth as AuthContext,
        'sourceSite.code'
      )
      where.push(scoped.sql)
      values.push(...scoped.params)
    const clause = where.join(' AND ')
      const [count] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) total FROM scheduled_employee_mutations sm JOIN employees e ON e.id=sm.employee_id JOIN sites sourceSite ON sourceSite.id=e.current_site_id JOIN sites targetSite ON targetSite.id=sm.target_site_id LEFT JOIN positions targetPosition ON targetPosition.id=sm.target_position_id WHERE ${clause}`,
        values
      )
      const [rows] = await pool.query<RowDataPacket[]>(
        `${scheduledMutationSelect} WHERE ${clause} ORDER BY sm.effective_from ASC,sm.created_at DESC,sm.id DESC LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize]
      )
    res.json({ items: rows, total: Number(count[0].total), page, pageSize })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.get(
  '/scheduled-status-changes',
  requirePermission('employees.view'),
  async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1))
      const pageSize = Math.min(
        500,
        Math.max(1, Number(req.query.pageSize ?? 50))
      )
      const where = ['1=1']
      const values: unknown[] = []
    const query = String(req.query.query ?? '')
      if (query) {
        where.push(
          '(e.full_name LIKE ? OR e.employee_number LIKE ? OR c.contract_number LIKE ?)'
        )
        values.push(`%${query}%`, `%${query}%`, `%${query}%`)
      }
      const sites = String(req.query.site ?? '')
        .split(',')
        .filter(Boolean)
      if (sites.length) {
        where.push(`s.code IN (${sites.map(() => '?').join(',')})`)
        values.push(...sites)
      }
      const statuses = String(req.query.status ?? '')
        .split(',')
        .filter(Boolean)
      if (statuses.length) {
        where.push(`sc.status IN (${statuses.map(() => '?').join(',')})`)
        values.push(...statuses)
      }
      const actions = String(req.query.action ?? '')
        .split(',')
        .filter(Boolean)
      if (actions.length) {
        where.push(`sc.action IN (${actions.map(() => '?').join(',')})`)
        values.push(...actions)
      }
      const scoped = scopeWhere(res.locals.auth as AuthContext, 's.code')
      where.push(scoped.sql)
      values.push(...scoped.params)
    const clause = where.join(' AND ')
    const from = `FROM scheduled_employee_status_changes sc JOIN employees e ON e.id=sc.employee_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN employee_contracts c ON c.id=sc.contract_id`
      const [count] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) total ${from} WHERE ${clause}`,
        values
      )
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT sc.uid,e.uid employeeUid,e.full_name employeeName,e.employee_number employeeNumber,s.code site,c.uid contractUid,c.contract_number contractNumber,sc.action,DATE_FORMAT(sc.effective_date,'%Y-%m-%d') effectiveDate,sc.reason,sc.status,sc.failure_reason failureReason,DATE_FORMAT(sc.applied_at,'%Y-%m-%dT%H:%i:%s') appliedAt ${from} WHERE ${clause} ORDER BY sc.effective_date ASC,sc.created_at DESC,sc.id DESC LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize]
      )
    res.json({ items: rows, total: Number(count[0].total), page, pageSize })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.get(
  '/contracts',
  requirePermission('employees.view'),
  async (req, res, next) => {
  try {
      const page = Math.max(1, Number(req.query.page ?? 1))
      const pageSize = Math.min(
        500,
        Math.max(1, Number(req.query.pageSize ?? 50))
      )
      const where = ['1=1']
      const values: unknown[] = []
      const query = String(req.query.query ?? '')
        .trim()
        .replace(/\s+/g, ' ')
      const coverage = String(req.query.coverage ?? '')
        .split(',')
        .filter(Boolean)
    const scoped = scopeWhere(res.locals.auth as AuthContext)
    if (coverage.length) {
        const sites = String(req.query.site ?? '')
          .split(',')
          .filter(Boolean)
        const statuses = String(req.query.status ?? '')
          .split(',')
          .filter(Boolean)
        const productionModules = String(req.query.productionModule ?? '')
          .split(',')
          .filter(Boolean)
        const productionSections = String(req.query.productionSection ?? '')
          .split(',')
          .filter(Boolean)
      const selections: string[] = []
      const selectionValues: unknown[] = []
      const today = businessDate()

      if (coverage.includes('ACTIVE_WITHOUT_VALID_CONTRACT')) {
        const coverageWhere = [
          actionableEmployeeSql(),
          `(
            (es.code='ACTIVE' AND NOT EXISTS (SELECT 1 FROM employee_contracts active_contract WHERE active_contract.employee_id=e.id AND active_contract.status='ACTIVE' AND active_contract.start_date<=? AND (active_contract.end_date IS NULL OR active_contract.end_date>=?)))
            OR
            (es.code='INACTIVE' AND e.resign_date IS NULL AND NOT EXISTS (SELECT 1 FROM employee_contracts any_contract WHERE any_contract.employee_id=e.id AND any_contract.status<>'CANCELLED'))
          )`,
          scoped.sql,
        ]
        const coverageValues: unknown[] = [today, today, ...scoped.params]
        if (query) {
          coverageWhere.push('(e.full_name LIKE ? OR e.nickname LIKE ? OR e.employee_number LIKE ? OR c.contract_number LIKE ?)')
          coverageValues.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`)
        }
        if (sites.length) {
          coverageWhere.push(`s.code IN (${sites.map(() => '?').join(',')})`)
          coverageValues.push(...sites)
        }
        if (statuses.length) {
          coverageWhere.push(`COALESCE(c.status,'MISSING') IN (${statuses.map(() => '?').join(',')})`)
          coverageValues.push(...statuses)
        }
        if (productionModules.length) {
          coverageWhere.push(`pm.uid IN (${productionModules.map(() => '?').join(',')})`)
          coverageValues.push(...productionModules)
        }
        if (productionSections.length) {
          coverageWhere.push(`ps.uid IN (${productionSections.map(() => '?').join(',')})`)
          coverageValues.push(...productionSections)
        }
        selections.push(`${contractCoverageSelect()} WHERE ${coverageWhere.join(' AND ')}`)
        selectionValues.push(...coverageValues)
      }

      const expiringCoverageOptions = [
        { value: 'EXPIRING_WITHIN_7_DAYS', days: 7 },
        { value: 'EXPIRING_WITHIN_14_DAYS', days: 14 },
      ] as const
      for (const option of expiringCoverageOptions) {
        if (!coverage.includes(option.value)) continue
        const expiringWhere = [
          "c.status='ACTIVE'",
          `c.end_date BETWEEN ? AND DATE_ADD(?, INTERVAL ${option.days} DAY)`,
          scoped.sql,
        ]
        const expiringValues: unknown[] = [today, today, ...scoped.params]
        if (query) {
          expiringWhere.push('(c.contract_number LIKE ? OR e.full_name LIKE ? OR e.nickname LIKE ? OR e.employee_number LIKE ?)')
          expiringValues.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`)
        }
        if (sites.length) {
          expiringWhere.push(`s.code IN (${sites.map(() => '?').join(',')})`)
          expiringValues.push(...sites)
        }
        if (statuses.length) {
          expiringWhere.push(`c.status IN (${statuses.map(() => '?').join(',')})`)
          expiringValues.push(...statuses)
        }
        if (productionModules.length) {
          expiringWhere.push(`pm.uid IN (${productionModules.map(() => '?').join(',')})`)
          expiringValues.push(...productionModules)
        }
        if (productionSections.length) {
          expiringWhere.push(`ps.uid IN (${productionSections.map(() => '?').join(',')})`)
          expiringValues.push(...productionSections)
        }
        selections.push(`${contractSelect()} WHERE ${expiringWhere.join(' AND ')}`)
        selectionValues.push(...expiringValues)
      }

      const expiredCoverageOptions = [
        { value: 'EXPIRED_WITHIN_14_DAYS', days: 14 },
        { value: 'EXPIRED_WITHIN_30_DAYS', days: 30 },
        { value: 'EXPIRED_WITHIN_60_DAYS', days: 60 },
      ] as const
      for (const option of expiredCoverageOptions) {
        if (!coverage.includes(option.value)) continue
        const recentlyExpiredWhere = [
          "c.status='EXPIRED'",
          `c.end_date BETWEEN DATE_SUB(?, INTERVAL ${option.days} DAY) AND DATE_SUB(?, INTERVAL 1 DAY)`,
          `NOT EXISTS (SELECT 1 FROM employee_contracts newer WHERE newer.employee_id=c.employee_id AND newer.status<>'CANCELLED' AND (newer.start_date>c.start_date OR (newer.start_date=c.start_date AND newer.id>c.id)))`,
          scoped.sql,
        ]
          const recentlyExpiredValues: unknown[] = [
            today,
            today,
            ...scoped.params,
          ]
        if (query) {
            recentlyExpiredWhere.push(
              '(c.contract_number LIKE ? OR e.full_name LIKE ? OR e.nickname LIKE ? OR e.employee_number LIKE ?)'
            )
            recentlyExpiredValues.push(
              `%${query}%`,
              `%${query}%`,
              `%${query}%`,
              `%${query}%`
            )
          }
          if (sites.length) {
            recentlyExpiredWhere.push(
              `s.code IN (${sites.map(() => '?').join(',')})`
            )
            recentlyExpiredValues.push(...sites)
          }
          if (statuses.length) {
            recentlyExpiredWhere.push(
              `c.status IN (${statuses.map(() => '?').join(',')})`
            )
            recentlyExpiredValues.push(...statuses)
          }
          if (productionModules.length) {
            recentlyExpiredWhere.push(
              `pm.uid IN (${productionModules.map(() => '?').join(',')})`
            )
            recentlyExpiredValues.push(...productionModules)
          }
          if (productionSections.length) {
            recentlyExpiredWhere.push(
              `ps.uid IN (${productionSections.map(() => '?').join(',')})`
            )
            recentlyExpiredValues.push(...productionSections)
          }
          selections.push(
            `${contractSelect()} WHERE ${recentlyExpiredWhere.join(' AND ')}`
          )
        selectionValues.push(...recentlyExpiredValues)
      }

      if (selections.length) {
        // Opsi rentang bersifat kumulatif (7 termasuk 14, 14 termasuk 30/60).
        // UNION mencegah baris ganda saat beberapa opsi dipilih bersamaan.
        const union = selections.join(' UNION ')
        const [count] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) total FROM (${union}) coverage_rows`,
          selectionValues
        )
        const [rows] = await pool.query<RowDataPacket[]>(
          `SELECT * FROM (${union}) coverage_rows ORDER BY startDate DESC, employeeName ASC LIMIT ? OFFSET ?`,
          [...selectionValues, pageSize, (page - 1) * pageSize]
        )
        res.json({ items: rows.map(mapContract), total: Number(count[0].total), page, pageSize })
        return
      }
    }
    if (query) {
      where.push('(c.contract_number LIKE ? OR e.full_name LIKE ? OR e.nickname LIKE ? OR e.employee_number LIKE ?)')
      values.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`)
    }
    const sites = String(req.query.site ?? '').split(',').filter(Boolean)
    if (sites.length) {
      where.push(`s.code IN (${sites.map(() => '?').join(',')})`)
      values.push(...sites)
    }
    const statuses = String(req.query.status ?? '').split(',').filter(Boolean)
    if (statuses.length) {
      where.push(`c.status IN (${statuses.map(() => '?').join(',')})`)
      values.push(...statuses)
    }
    const productionModules = String(req.query.productionModule ?? '').split(',').filter(Boolean)
    if (productionModules.length) {
      where.push(`pm.uid IN (${productionModules.map(() => '?').join(',')})`)
      values.push(...productionModules)
    }
    const productionSections = String(req.query.productionSection ?? '').split(',').filter(Boolean)
    if (productionSections.length) {
      where.push(`ps.uid IN (${productionSections.map(() => '?').join(',')})`)
      values.push(...productionSections)
    }
    where.push(scoped.sql); values.push(...scoped.params)
    const clause = where.join(' AND ')
    const [count] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) total ${contractFrom()} WHERE ${clause}`, values)
    const [rows] = await pool.query<RowDataPacket[]>(`${contractSelect()} WHERE ${clause} ORDER BY c.start_date DESC LIMIT ? OFFSET ?`, [...values, pageSize, (page - 1) * pageSize])
    res.json({ items: rows.map(mapContract), total: Number(count[0].total), page, pageSize })
  } catch (error) { next(error) }
})
employeesRouter.get('/contracts/summary', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const where = ['1=1']
    const values: unknown[] = []
    const sites = String(req.query.site ?? '').split(',').filter(Boolean)
    if (sites.length) {
      where.push(`s.code IN (${sites.map(() => '?').join(',')})`)
      values.push(...sites)
    }
    const productionModules = String(req.query.productionModule ?? '').split(',').filter(Boolean)
    if (productionModules.length) {
      where.push(`pm.uid IN (${productionModules.map(() => '?').join(',')})`)
      values.push(...productionModules)
    }
    const productionSections = String(req.query.productionSection ?? '').split(',').filter(Boolean)
    if (productionSections.length) {
      where.push(`ps.uid IN (${productionSections.map(() => '?').join(',')})`)
      values.push(...productionSections)
    }
    const scoped = scopeWhere(res.locals.auth as AuthContext)
    where.push(scoped.sql)
    values.push(...scoped.params)
    const today = businessDate()
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
        COALESCE(SUM(CASE WHEN c.status='ACTIVE' AND c.start_date<=? AND (c.end_date IS NULL OR c.end_date>=?) THEN 1 ELSE 0 END), 0) activeValid,
        COALESCE(SUM(CASE WHEN c.status='ACTIVE' AND c.end_date BETWEEN ? AND DATE_ADD(?, INTERVAL 7 DAY) THEN 1 ELSE 0 END), 0) expiringWithin7Days,
        COALESCE(SUM(CASE WHEN c.status='DRAFT' THEN 1 ELSE 0 END), 0) drafts,
        COALESCE(SUM(CASE WHEN c.status='SCHEDULED' THEN 1 ELSE 0 END), 0) scheduled,
        COUNT(c.id) totalContracts
      ${contractFrom()} WHERE ${where.join(' AND ')}`,
      [today, today, today, today, ...values]
    )
    const [employeesWithoutContract] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) total
       FROM employees e
       JOIN employee_statuses es ON es.id=e.employee_status_id
       JOIN employee_types et ON et.id=e.employee_type_id
       JOIN sites s ON s.id=e.current_site_id
       LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id
       LEFT JOIN production_modules pm ON pm.id=pms.production_module_id
       LEFT JOIN production_sections ps ON ps.id=pms.production_section_id
       WHERE ${where.join(' AND ')}
         AND ${actionableEmployeeSql()}
         AND (
           (
             es.code='ACTIVE'
             AND NOT EXISTS (
               SELECT 1 FROM employee_contracts c
               WHERE c.employee_id=e.id AND c.status='ACTIVE' AND c.start_date<=?
                 AND (c.end_date IS NULL OR c.end_date>=?)
             )
           )
           OR
           (
             es.code='INACTIVE'
             AND e.resign_date IS NULL
             AND NOT EXISTS (
               SELECT 1 FROM employee_contracts c
               WHERE c.employee_id=e.id AND c.status<>'CANCELLED'
             )
           )
         )`,
      [...values, today, today]
    )
    const summary = rows[0] ?? {}
    res.json({
      activeValid: Number(summary.activeValid ?? 0),
      expiringWithin7Days: Number(summary.expiringWithin7Days ?? 0),
      activeWithoutValidContract: Number(employeesWithoutContract[0]?.total ?? 0),
      drafts: Number(summary.drafts ?? 0),
      scheduled: Number(summary.scheduled ?? 0),
      totalContracts: Number(summary.totalContracts ?? 0),
    })
  } catch (error) { next(error) }
})
employeesRouter.get('/contracts/conflicts', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const scope = scopeWhere(res.locals.auth as AuthContext)
    const today = businessDate()
    const page = Math.max(1, Number(req.query.page ?? 1) || 1)
    const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 50) || 50))
    const dataset = `
      SELECT
        e.uid employeeUid,
        e.employee_number employeeNumber,
        e.full_name fullName,
        s.code site,
        es.code currentStatus,
        e.resign_date resignDate,
        et.code employeeType,
        MAX(${legacyArchiveOriginSql()}) legacyArchiveOrigin,
        COUNT(DISTINCT active_contract.id) activeContracts,
        COUNT(DISTINCT any_contract.id) nonCancelledContracts,
        GROUP_CONCAT(DISTINCT active_contract.contract_number ORDER BY active_contract.contract_number SEPARATOR ', ') activeContractNumbers
      FROM employees e
      JOIN sites s ON s.id=e.current_site_id
      JOIN employee_statuses es ON es.id=e.employee_status_id
      JOIN employee_types et ON et.id=e.employee_type_id
      LEFT JOIN employee_contracts active_contract
        ON active_contract.employee_id=e.id
       AND active_contract.status='ACTIVE'
       AND active_contract.start_date<=?
       AND (active_contract.end_date IS NULL OR active_contract.end_date>=?)
      LEFT JOIN employee_contracts any_contract
        ON any_contract.employee_id=e.id
       AND any_contract.status<>'CANCELLED'
      WHERE ${scope.sql}
      GROUP BY e.id,e.uid,e.employee_number,e.full_name,s.code,es.code,e.resign_date,et.code`
    const conflictPredicate = `
      activeContracts>1
      OR (currentStatus IN ('RESIGNED','LEAVE') AND activeContracts>0)
      OR (currentStatus='ACTIVE' AND activeContracts=0)
      OR (currentStatus='INACTIVE' AND activeContracts>0)
      OR (currentStatus='INACTIVE' AND resignDate IS NULL AND activeContracts=0 AND nonCancelledContracts=0 AND employeeType<>'LEGACY_UNKNOWN' AND legacyArchiveOrigin=0)
      OR (employeeType='LEGACY_UNKNOWN' AND (currentStatus='ACTIVE' OR activeContracts>0))`
    const values = [today, today, ...scope.params]
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) total FROM (${dataset}) conflicts WHERE ${conflictPredicate}`,
      values
    )
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM (${dataset}) conflicts
       WHERE ${conflictPredicate}
       ORDER BY site,employeeNumber
       LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize]
    )
    const total = Number(countRows[0]?.total ?? 0)
    res.json({
      items: rows.map((row) => cronConflict({ employeeType: row.employeeType, employeeUid: String(row.employeeUid), employeeNumber: String(row.employeeNumber), fullName: String(row.fullName), site: String(row.site), currentStatus: String(row.currentStatus), activeContracts: Number(row.activeContracts), nonCancelledContracts: Number(row.nonCancelledContracts), activeContractNumbers: row.activeContractNumbers ? String(row.activeContractNumbers) : null })),
      ...paginationMeta(total, page, pageSize),
    })
  } catch (error) { next(error) }
})
employeesRouter.post('/contracts/reconcile', requirePermission('employees.manage'), async (req, res, next) => {
  try {
    const auth = res.locals.auth as AuthContext
    if (!auth.roles.includes('SUPER_ADMIN')) {
      throw new ApiError(403, 'Rekonsiliasi kontrak manual hanya dapat dijalankan oleh Super Admin.')
    }
    const result = await runContractsReconcile()
    await writeAudit({
      auth,
      request: req,
      action: 'OTHER',
      table: 'cron_runs',
      recordUid: result.runUid,
      description: `Menjalankan rekonsiliasi kontrak manual dengan hasil ${result.status}.`,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})
employeesRouter.get('/documents', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1)); const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize ?? 50)))
    const where = ['1=1']; const values: unknown[] = []; const query = String(req.query.query ?? '')
    if (query) { where.push('(d.name LIKE ? OR d.document_number LIKE ? OR e.full_name LIKE ? OR e.employee_number LIKE ?)'); values.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`) }
    const sites = String(req.query.site ?? '').split(',').filter(Boolean); if (sites.length) { where.push(`s.code IN (${sites.map(() => '?').join(',')})`); values.push(...sites) }
    const statuses = String(req.query.status ?? '').split(',').filter(Boolean); if (statuses.length) { where.push(`d.status IN (${statuses.map(() => '?').join(',')})`); values.push(...statuses) }
    const scoped = scopeWhere(res.locals.auth as AuthContext); where.push(scoped.sql); values.push(...scoped.params)
    const clause = where.join(' AND ')
    const [count] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) total ${documentFrom()} WHERE ${clause}`, values)
    const [rows] = await pool.query<RowDataPacket[]>(`${documentSelect()} WHERE ${clause} ORDER BY d.expiry_date LIMIT ? OFFSET ?`, [...values, pageSize, (page - 1) * pageSize])
    res.json({ items: rows.map(mapDocument), total: Number(count[0].total), page, pageSize })
  } catch (error) { next(error) }
})
employeesRouter.get('/contracts/print-previews', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const contractUids = z.array(z.string().uuid()).min(1).max(50).parse(String(req.query.contractUids ?? '').split(',').filter(Boolean))
    const unique = [...new Set(contractUids)]
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT c.uid,c.terms_json termsJson,s.code site,ct.code contractType,et.code employeeType
       FROM employee_contracts c
       JOIN contract_types ct ON ct.id=c.contract_type_id
       JOIN employees e ON e.id=c.employee_id
       JOIN employee_types et ON et.id=e.employee_type_id
       JOIN sites s ON s.id=e.current_site_id
       WHERE c.uid IN (${unique.map(() => '?').join(',')})`,
      unique
    )
    const byUid = new Map(rows.map((row) => [row.uid, row]))
    const items = unique.map((uid) => {
      const row = byUid.get(uid)
      if (!row) throw new ApiError(404, 'Kontrak tidak ditemukan.')
      enforceSite(res.locals.auth as AuthContext, row.site)
      assertContractPrintEligible(row.employeeType, row.contractType, row.termsJson)
        const terms =
          typeof row.termsJson === 'string'
            ? JSON.parse(row.termsJson || '{}')
            : (row.termsJson ?? {})
        if (!terms.contractPrintV2)
          throw new ApiError(
            409,
            'Preview format PKWT terbaru belum dibuat. Buat snapshot kontrak terlebih dahulu.'
          )
      return terms.contractPrintV2
    })
    res.json({ items })
    } catch (error) {
      next(error)
    }
  }
)
employeesRouter.get(
  '/contracts/:contractUid',
  requirePermission('employees.view'),
  async (req, res, next) => {
  try {
    const uid = routeParam(req.params.contractUid)
      const [rows] = await pool.query<RowDataPacket[]>(
        `${contractSelect()} WHERE c.uid=?`,
        [uid]
      )
    const row = rows[0]
    if (!row) throw new ApiError(404, 'Kontrak tidak ditemukan.')
    enforceSite(res.locals.auth as AuthContext, row.site)

    const [lifecycleEvents] = await pool.query<RowDataPacket[]>(
      `SELECT ev.uid,ev.from_status fromStatus,ev.to_status toStatus,
              DATE_FORMAT(ev.effective_date,'%Y-%m-%d') effectiveDate,
              ev.reason,ev.source,COALESCE(u.full_name,'Sistem') actorName,
              DATE_FORMAT(ev.created_at,'%Y-%m-%dT%H:%i:%s') createdAt
       FROM employee_contract_lifecycle_events ev
       LEFT JOIN users u ON u.id=ev.actor_user_id
       WHERE ev.contract_id=?
       ORDER BY ev.effective_date,ev.id`,
      [row.internalContractId]
    )
    const [correctionRows] = await pool.query<RowDataPacket[]>(
      `SELECT al.uid,al.action,al.description,al.reason,
              al.before_data beforeData,al.after_data afterData,
              COALESCE(u.full_name,'Sistem') actorName,
              DATE_FORMAT(al.occurred_at,'%Y-%m-%dT%H:%i:%s') occurredAt
       FROM audit_logs al
       LEFT JOIN users u ON u.id=al.user_id
       WHERE al.table_name='employee_contracts'
         AND al.action='UPDATE'
         AND (al.record_id=? OR al.record_uid=?)
       ORDER BY al.occurred_at,al.id`,
      [row.internalContractId, uid]
    )
    const correctionHistory = correctionRows.map((item) => ({
      ...item,
      beforeData: parseAuditData(item.beforeData),
      afterData: parseAuditData(item.afterData),
    }))
    res.json({ ...mapContract(row), lifecycleEvents, correctionHistory })
    } catch (error) {
      next(error)
    }
  }
)
employeesRouter.get(
  '/documents/:documentUid',
  requirePermission('employees.view'),
  async (req, res, next) => {
    try {
      const uid = routeParam(req.params.documentUid)
      const [rows] = await pool.query<RowDataPacket[]>(
        `${documentSelect()} WHERE d.uid=?`,
        [uid]
      )
      if (!rows[0]) throw new ApiError(404, 'Dokumen tidak ditemukan.')
      enforceSite(res.locals.auth as AuthContext, rows[0].site)
      res.json(mapDocument(rows[0]))
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.get(
  '/contracts/:contractUid/print-preview',
  requirePermission('employees.view'),
  async (req, res, next) => {
  try {
    const uid = routeParam(req.params.contractUid)
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT c.terms_json termsJson,s.code site,ct.code contractType,et.code employeeType
       FROM employee_contracts c
       JOIN contract_types ct ON ct.id=c.contract_type_id
       JOIN employees e ON e.id=c.employee_id
       JOIN employee_types et ON et.id=e.employee_type_id
       JOIN sites s ON s.id=e.current_site_id
       WHERE c.uid=?`,
      [uid]
    )
    const row = rows[0]
    if (!row) throw new ApiError(404, 'Kontrak tidak ditemukan.')
    enforceSite(res.locals.auth as AuthContext, row.site)
    assertContractPrintEligible(row.employeeType, row.contractType, row.termsJson)
      const terms =
        typeof row.termsJson === 'string'
          ? JSON.parse(row.termsJson || '{}')
          : (row.termsJson ?? {})
      if (!terms.contractPrintV2)
        throw new ApiError(
          409,
          'Preview format PKWT terbaru belum dibuat. Buat snapshot kontrak terlebih dahulu.'
        )
    res.json(terms.contractPrintV2)
    } catch (error) {
      next(error)
    }
  }
)
employeesRouter.post(
  '/contracts/:contractUid/normalize-print-snapshot',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
    const auth = res.locals.auth as AuthContext
    const uid = routeParam(req.params.contractUid)
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT c.id,c.terms_json termsJson,s.code site,ct.code contractType,et.code employeeType,
              DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,
              DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,
              DATE_FORMAT(c.signed_date,'%Y-%m-%d') signedDate
       FROM employee_contracts c
       JOIN contract_types ct ON ct.id=c.contract_type_id
       JOIN employees e ON e.id=c.employee_id
       JOIN employee_types et ON et.id=e.employee_type_id
       JOIN sites s ON s.id=e.current_site_id
       WHERE c.uid=?`,
      [uid]
    )
    const row = rows[0]
    if (!row) throw new ApiError(404, 'Kontrak tidak ditemukan.')
    enforceSite(auth, row.site)
    assertContractPrintEligible(row.employeeType, row.contractType, row.termsJson)
      const terms =
        typeof row.termsJson === 'string'
          ? JSON.parse(row.termsJson || '{}')
          : (row.termsJson ?? {})
      if (!terms.contractPrintV1 && !terms.contractPrintV2)
        throw new ApiError(409, 'Snapshot kontrak belum tersedia.')
      if (terms.contractPrintV1)
        terms.contractPrintV1.contract = {
          ...terms.contractPrintV1.contract,
          startDate: row.startDate,
          endDate: row.endDate,
          signedDate: row.signedDate,
        }
      if (terms.contractPrintV2)
        terms.contractPrintV2.contract = {
          ...terms.contractPrintV2.contract,
          startDate: row.startDate,
          endDate: row.endDate,
          signedDate: row.signedDate,
        }
      await pool.execute(
        'UPDATE employee_contracts SET terms_json=?,updated_by=? WHERE id=?',
        [JSON.stringify(terms), auth.id, row.id]
      )
    res.status(204).end()
    } catch (error) {
      next(error)
    }
  }
)
employeesRouter.post(
  '/contracts/print-snapshots',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      const input = printSnapshotsInput.parse(req.body)
      const contractUids = [...new Set(input.contractUids)]
      await conn.beginTransaction()
      const items = []
      for (const uid of contractUids) {
        items.push(await ensureContractPrintSnapshot(conn, auth, req, uid))
      }
      await conn.commit()
      res.json({ items })
    } catch (e) {
      await conn.rollback()
      next(e)
    } finally {
      conn.release()
    }
  }
)
employeesRouter.post(
  '/contracts/:contractUid/print-snapshot',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      const uid = routeParam(req.params.contractUid)
      await conn.beginTransaction()
      const snapshot = await ensureContractPrintSnapshot(conn, auth, req, uid)
      await conn.commit()
      res.json(snapshot)
    } catch (e) {
      await conn.rollback()
      next(e)
    } finally {
      conn.release()
    }
  }
)

employeesRouter.post(
  '/import/preview',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
    const { items } = employeeImportInput.parse(req.body)
      const rows = await validateEmployeeImport(
        items,
        res.locals.auth as AuthContext
      )
    res.json({
      rows: rows.map(({ input: _input, ...row }) => row),
      total: rows.length,
      valid: rows.filter((row) => row.valid).length,
      invalid: rows.filter((row) => !row.valid).length,
    })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/import',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  const conn = await pool.getConnection()
  try {
    const { items } = employeeImportInput.parse(req.body)
    const auth = res.locals.auth as AuthContext
    const rows = await validateEmployeeImport(items, auth)
    const invalid = rows.filter((row) => !row.valid || !row.input)
    if (invalid.length) {
      throw new ApiError(422, 'Import belum dapat dieksekusi. Perbaiki seluruh baris yang tidak valid.')
    }
    await conn.beginTransaction()
    const created: Array<{ uid: string; employeeNumber: string } | undefined> = new Array(rows.length)
    const creationOrder = rows
      .map((row, index) => ({ row, index }))
      .sort((left, right) => Number(Boolean(right.row.employeeNumber)) - Number(Boolean(left.row.employeeNumber)))
    for (const { row, index } of creationOrder) {
      created[index] = await createEmployeeInTransaction(conn, row.input!, auth, req, row.employeeNumber)
    }
    await conn.commit()
    res.status(201).json({ created: created.filter((item): item is { uid: string; employeeNumber: string } => Boolean(item)) })
  } catch (error) {
    await conn.rollback()
    if (error instanceof EmployeeNumberSequenceExhaustedError) {
      next(new ApiError(422, error.message))
      return
    }
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
        next(
          new ApiError(
            409,
            'Data unik sudah digunakan oleh karyawan lain. Muat ulang preview lalu periksa kembali.'
          )
        )
      return
    }
    next(error)
    } finally {
      conn.release()
    }
  }
)

employeesRouter.post(
  '/mutations/import/preview',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const input = mutationImportInput.parse(req.body)
      const rows = await validateMutationImport(
        input.items,
        input.reason,
        res.locals.auth as AuthContext
      )
      res.json({
        rows: rows.map(({ prepared: _prepared, ...row }) => row),
        total: rows.length,
        valid: rows.filter((row) => row.valid).length,
        invalid: rows.filter((row) => !row.valid).length,
      })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/mutations/import',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    let conn: PoolConnection | undefined
    try {
      const input = mutationImportInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      const rows = await validateMutationImport(input.items, input.reason, auth)
      if (rows.some((row) => !row.valid || !row.prepared)) {
        throw new ApiError(
          422,
          'Import belum dapat dieksekusi. Perbaiki seluruh baris yang tidak valid.'
        )
      }
      const prepared = rows.map((row) => row.prepared!)
      conn = await pool.getConnection()
      await conn.beginTransaction()

      const employeeIds = prepared
        .map((item) => Number(item.employee.id))
        .sort((left, right) => left - right)
      const placeholders = employeeIds.map(() => '?').join(',')
      const [lockedEmployees] = await conn.query<RowDataPacket[]>(
        `SELECT e.id,e.uid,e.employee_number employeeNumber,
                e.current_site_id currentSiteId,e.current_department_id currentDepartmentId,
                e.current_position_id currentPositionId,e.current_work_group_id currentWorkGroupId,
                e.current_production_module_section_id currentProductionModuleSectionId,
                e.employee_type_id employeeTypeId,e.employee_status_id employeeStatusId,
                s.code site
           FROM employees e
           JOIN sites s ON s.id=e.current_site_id
          WHERE e.id IN (${placeholders})
          ORDER BY e.id FOR UPDATE`,
        employeeIds
      )
      if (lockedEmployees.length !== prepared.length) {
        throw new ApiError(
          409,
          'Data karyawan berubah. Muat ulang preview import.'
        )
      }
      const lockedById = new Map(
        lockedEmployees.map((employee) => [Number(employee.id), employee])
      )
      for (const item of prepared) {
        const locked = lockedById.get(Number(item.employee.id))
        if (
          !locked ||
          Number(locked.currentSiteId) !==
            Number(item.employee.currentSiteId) ||
          Number(locked.currentDepartmentId ?? 0) !==
            Number(item.employee.currentDepartmentId ?? 0) ||
          Number(locked.currentPositionId ?? 0) !==
            Number(item.employee.currentPositionId ?? 0) ||
          Number(locked.currentWorkGroupId ?? 0) !==
            Number(item.employee.currentWorkGroupId ?? 0) ||
          Number(locked.currentProductionModuleSectionId ?? 0) !==
            Number(item.employee.currentProductionModuleSectionId ?? 0) ||
          Number(locked.employeeTypeId) !==
            Number(item.employee.employeeTypeId) ||
          Number(locked.employeeStatusId) !==
            Number(item.employee.employeeStatusId)
        ) {
          throw new ApiError(
            409,
            `Data penempatan ${item.employee.employeeNumber} berubah. Muat ulang preview import.`
      )
        }
        enforceSite(auth, String(locked.site))
        enforceSite(auth, item.input.site)
      }

      const [openSchedules] = await conn.query<RowDataPacket[]>(
        `SELECT employee_id employeeId
           FROM scheduled_employee_mutations
          WHERE employee_id IN (${placeholders})
            AND status IN ('SCHEDULED','FAILED')
          ORDER BY employee_id FOR UPDATE`,
        employeeIds
      )
      if (openSchedules[0]) {
        const blocked = lockedById.get(Number(openSchedules[0].employeeId))
        throw new ApiError(
          409,
          `Karyawan ${blocked?.employeeNumber ?? ''} masih memiliki mutasi terjadwal yang belum diselesaikan.`
        )
      }
      const [openStatusChanges] = await conn.query<RowDataPacket[]>(
        `SELECT employee_id employeeId
           FROM scheduled_employee_status_changes
          WHERE employee_id IN (${placeholders})
            AND status IN ('SCHEDULED','FAILED')
          ORDER BY employee_id FOR UPDATE`,
        employeeIds
      )
      if (openStatusChanges[0]) {
        const blocked = lockedById.get(Number(openStatusChanges[0].employeeId))
        throw new ApiError(
          409,
          `Karyawan ${blocked?.employeeNumber ?? ''} masih memiliki perubahan status kerja terjadwal.`
        )
      }
      let applied = 0
      let scheduled = 0
      const today = businessDate()
      for (const item of prepared) {
        const employeeId = Number(item.employee.id)
        await assertHistoricalMutationSafe(
          async (sql,values) => {
            const [rows]=await conn!.query<RowDataPacket[]>(sql,values)
            return rows
          },
          { employeeId,employeeNumber:String(item.employee.employeeNumber),effectiveFrom:item.input.effectiveFrom,targetSiteId:Number(item.refs.siteId) }
        )
        const mutationUid = randomUUID()
        if (item.input.effectiveFrom <= today) {
          const timeline = await applyEffectiveMutationHistory(conn, {
            employeeId,
            employeeNumber: String(item.employee.employeeNumber),
            effectiveFrom: item.input.effectiveFrom,
            changeType: 'TRANSFER',
            refs: item.refs,
            mutationUid,
            reason: input.reason,
            actorUserId: auth.id,
          })
          await conn.execute(
            `UPDATE employees
                SET employee_type_id=?,current_site_id=?,current_department_id=?,
                    current_position_id=?,current_work_group_id=?,
                    current_production_module_section_id=?,updated_by=?
              WHERE id=?`,
            [
              item.refs.typeId,
              item.refs.siteId,
              item.refs.departmentId,
              item.refs.positionId,
              item.refs.workGroupId,
              item.refs.productionModuleSectionId,
              auth.id,
              employeeId,
            ]
          )
          await reconcileProductionAssignmentsAtEmploymentBoundary(
            conn,
            employeeId,
            item.input.effectiveFrom,
            auth.id
          )
          await reconcileShiftAssignmentsAtSiteBoundary(conn, {
            employeeId,
            targetSiteId: Number(item.refs.siteId),
            effectiveFrom: item.input.effectiveFrom,
            actorUserId: auth.id,
          })
          await writeAudit(
            {
              auth,
              request: req,
              siteId: Number(item.refs.siteId),
              action: 'CREATE',
              table: 'employee_employment_histories',
              recordUid: mutationUid,
              description: `Mengimpor mutasi site untuk ${item.employee.employeeNumber}.`,
              reason: input.reason,
              afterData: {
                employeeNumber: item.employee.employeeNumber,
                sourceSite: item.employee.site,
                targetSite: item.input.site,
                effectiveFrom: item.input.effectiveFrom,
                source: 'EXCEL_IMPORT',
                carriedForwardStatusHistories:
                  timeline.laterStatusHistories.length,
              },
            },
            conn
          )
          applied += 1
        } else {
          const timeline = await resolveMutationTimeline(
            async (sql, values) => {
              const [historyRows] = await conn!.query<RowDataPacket[]>(sql, values)
              return historyRows
            },
            {
              employeeId,
              employeeNumber: String(item.employee.employeeNumber),
              effectiveFrom: item.input.effectiveFrom,
              changeType: 'TRANSFER',
              lock: true,
            }
          )
          await conn.execute(
            `INSERT INTO scheduled_employee_mutations(
               uid,employee_id,base_history_id,target_site_id,target_department_id,
               target_position_id,target_work_group_id,target_production_module_section_id,
               target_employee_type_id,effective_from,change_type,reason,status,
               created_by,updated_by
             ) VALUES(?,?,?,?,?,?,?,?,?,?,'TRANSFER',?,'SCHEDULED',?,?)`,
            [
              mutationUid,
              employeeId,
              timeline.base.id,
              item.refs.siteId,
              item.refs.departmentId,
              item.refs.positionId,
              item.refs.workGroupId,
              item.refs.productionModuleSectionId,
              item.refs.typeId,
              item.input.effectiveFrom,
              input.reason,
              auth.id,
              auth.id,
            ]
          )
          await writeAudit(
            {
              auth,
              request: req,
              siteId: Number(item.refs.siteId),
              action: 'CREATE',
              table: 'scheduled_employee_mutations',
              recordUid: mutationUid,
              description: `Mengimpor jadwal mutasi site untuk ${item.employee.employeeNumber} pada ${item.input.effectiveFrom}.`,
              reason: input.reason,
              afterData: {
                employeeNumber: item.employee.employeeNumber,
                sourceSite: item.employee.site,
                targetSite: item.input.site,
                effectiveFrom: item.input.effectiveFrom,
                source: 'EXCEL_IMPORT',
              },
            },
            conn
          )
          scheduled += 1
        }
      }
      await conn.commit()
      res.status(201).json({ applied, scheduled })
    } catch (error) {
      if (conn) await conn.rollback()
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
        next(
          new ApiError(
            409,
            'Data mutasi berubah atau sudah dijadwalkan. Muat ulang preview lalu coba kembali.'
          )
        )
        return
      }
      next(error)
    } finally {
      conn?.release()
    }
  }
)

employeesRouter.post('/batch-delete/preview', requirePermission('employees.manage'), async (req, res, next) => {
  try {
    assertEmployeePermanentDeleteAccess(res.locals.auth as AuthContext)
    const input = employeeBatchDeletePreviewInput.parse(req.body)
    const clauses: string[] = []
    const params: string[] = []
    if (input.site !== 'ALL') { clauses.push('s.code=?'); params.push(input.site) }
    if (input.employeeType !== 'ALL') { clauses.push('et.code=?'); params.push(input.employeeType) }
    if (input.employeeStatus !== 'ALL') { clauses.push('es.code=?'); params.push(input.employeeStatus) }
    if (input.search) {
      clauses.push('(e.employee_number LIKE ? OR e.full_name LIKE ?)')
      params.push(`%${input.search}%`, `%${input.search}%`)
    }
    const from = `FROM employees e JOIN sites s ON s.id=e.current_site_id
      JOIN employee_types et ON et.id=e.employee_type_id JOIN employee_statuses es ON es.id=e.employee_status_id
      WHERE ${clauses.join(' AND ') || '1=1'}`
    const [counts] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) total ${from}`, params)
    const [employees] = await pool.query<EmployeeDeletionRow[]>(
      `SELECT e.id,e.uid,e.employee_number employeeNumber,e.full_name fullName,s.id siteId,s.code siteCode
       ${from} ORDER BY e.employee_number,e.id LIMIT ? OFFSET ?`,
      [...params, input.pageSize, (input.page - 1) * input.pageSize]
    )
    const rows = []
    for (const employee of employees) rows.push(await employeeBatchDeletionPreview(pool, employee))
    res.json({ rows, total: Number(counts[0]?.total ?? 0), page: input.page, pageSize: input.pageSize })
  } catch (error) { next(error) }
})

employeesRouter.post('/batch-delete', requirePermission('employees.manage'), async (req, res, next) => {
  let conn: PoolConnection | undefined
  let lifecycleLock = false
  let transactionStarted = false
  try {
    const auth = res.locals.auth as AuthContext
    assertEmployeePermanentDeleteAccess(auth)
    const input = employeeBatchDeleteInput.parse(req.body)
    conn = await pool.getConnection()
    const [locks] = await conn.query<RowDataPacket[]>('SELECT GET_LOCK(?,0) acquired', ['hris:contracts:reconcile'])
    lifecycleLock = Number(locks[0]?.acquired) === 1
    if (!lifecycleLock) throw new ApiError(409, 'Rekonsiliasi lifecycle sedang berjalan. Tunggu proses selesai.')
    // Current committed facts must be visible after waiting for Payroll/employee locks.
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    await conn.beginTransaction()
    transactionStarted = true
    const placeholders = input.employeeUids.map(() => '?').join(',')
    const [targets] = await conn.query<EmployeeDeletionRow[]>(
      `SELECT e.id,e.uid,e.employee_number employeeNumber,e.full_name fullName,s.id siteId,s.code siteCode
       FROM employees e JOIN sites s ON s.id=e.current_site_id WHERE e.uid IN (${placeholders}) ORDER BY e.id`, input.employeeUids
    )
    if (targets.length !== input.employeeUids.length) throw new ApiError(409, 'Sebagian karyawan pilihan sudah tidak tersedia. Muat ulang preview.')
    // Payroll prepares PROCESSING under the period lock; take the same locks first.
    const [lockedPeriods] = await conn.query<RowDataPacket[]>(
      `SELECT pp.id FROM payroll_periods pp WHERE ${targets.map(() => employeeBatchPayrollCoverageSql).join(' OR ')} ORDER BY pp.id FOR UPDATE`,
      targets.map((employee) => employee.id)
    )
    const siteIds = [...new Set(targets.map((employee) => Number(employee.siteId)))].sort((left, right) => left - right)
    await conn.query('SELECT id FROM sites WHERE id IN (' + siteIds.map(() => '?').join(',') + ') ORDER BY id FOR UPDATE', siteIds)
    // Do not rely on the unlocked candidate snapshot for placement or existence.
    const employees: EmployeeDeletionRow[] = []
    for (const target of targets) employees.push(await loadEmployeeForPermanentDelete(conn, target.uid, true))
    const [currentPeriods] = await conn.query<RowDataPacket[]>(
      `SELECT pp.id FROM payroll_periods pp WHERE ${employees.map(() => employeeBatchPayrollCoverageSql).join(' OR ')} ORDER BY pp.id`,
      employees.map((employee) => employee.id)
    )
    const lockedPeriodIds = new Set(lockedPeriods.map((period) => Number(period.id)))
    if (currentPeriods.some((period) => !lockedPeriodIds.has(Number(period.id)))) {
      throw new ApiError(409, 'Penempatan atau histori karyawan berubah. Muat ulang preview sebelum menghapus batch.')
    }
    const previews = []
    for (const employee of employees) previews.push(await employeeBatchDeletionPreview(conn, employee, true))
    const blocked = previews.filter((preview) => !preview.canDelete)
    if (blocked.length) throw new ApiError(409, `Batch dibatalkan. ${blocked.map((preview) => `${preview.employee.employeeNumber}: ${preview.blockers.join(' ')}`).join(' ')}`)
    let deletedRecords = 0
    let unlinkedRecords = 0
    const batchUid = randomUUID()
    for (let index = 0; index < employees.length; index++) {
      const employee = employees[index]
      const cleanup = await deleteEmployeeAdministrativeData(conn, Number(employee.id), auth.id)
      const [deleted] = await conn.execute<ResultSetHeader>('DELETE FROM employees WHERE id=?', [employee.id])
      if (deleted.affectedRows !== 1) throw new ApiError(409, 'Batch dibatalkan: karyawan gagal dihapus tepat satu baris.')
      deletedRecords += cleanup.deletedRecords + 1
      unlinkedRecords += cleanup.unlinkedRecords
      await writeAudit({ auth, request: req, module: 'EMPLOYEES', siteId: Number(employee.siteId),
        action: 'DELETE', table: 'employees', recordId: Number(employee.id), recordUid: employee.uid,
        description: `Menghapus permanen karyawan ${employee.employeeNumber} melalui batch.`, reason: input.reason,
        beforeData: { batchUid, employeeNumber: employee.employeeNumber, fullName: employee.fullName, site: employee.siteCode, dependencies: previews[index].dependencies },
        afterData: { batchUid, employeeDeleted: true, deletedRecords: cleanup.deletedRecords + 1, unlinkedRecords: cleanup.unlinkedRecords },
      }, conn)
    }
    await writeAudit({ auth, request: req, module: 'EMPLOYEES', action: 'DELETE', table: 'employees', recordUid: batchUid,
      description: `Menghapus permanen ${employees.length} karyawan melalui batch.`, reason: input.reason,
      afterData: { batchUid, employeeUids: employees.map((employee) => employee.uid), deletedEmployees: employees.length, deletedRecords, unlinkedRecords },
    }, conn)
    await conn.commit()
    transactionStarted = false
    res.json({ deleted: true, deletedEmployees: employees.length, deletedRecords, unlinkedRecords })
  } catch (error) {
    if (conn && transactionStarted) await conn.rollback()
    next(error)
  } finally {
    if (conn) {
      try { if (lifecycleLock) await conn.query('SELECT RELEASE_LOCK(?)', ['hris:contracts:reconcile']) }
      finally { conn.release() }
    }
  }
})

employeesRouter.get(
  '/:uid/deletion-preview',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      assertEmployeePermanentDeleteAccess(auth)
      const employeeUid = z.string().uuid().parse(routeParam(req.params.uid))
      const employee = await loadEmployeeForPermanentDelete(pool, employeeUid)
      const metrics = await employeeDeletionMetrics(pool, Number(employee.id))
      res.json(employeeDeletionPreviewDto(employee, metrics))
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.delete(
  '/:uid',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      assertEmployeePermanentDeleteAccess(auth)
      const employeeUid = z.string().uuid().parse(routeParam(req.params.uid))
      const input = employeePermanentDeleteInput.parse(req.body)

      await conn.beginTransaction()
      const employee = await loadEmployeeForPermanentDelete(
        conn,
        employeeUid,
        true
      )
      if (input.confirmation !== employee.employeeNumber) {
        throw new ApiError(422, 'Nomor karyawan konfirmasi tidak sesuai.')
      }

      const metrics = await employeeDeletionMetrics(conn, Number(employee.id))
      const preview = employeeDeletionPreviewDto(employee, metrics)
      if (!preview.canDelete) {
        throw new ApiError(
          409,
          `Karyawan tidak dapat dihapus permanen. ${preview.blockers.join(' ')}`
        )
      }

      const cleanup = await deleteEmployeeAdministrativeData(
        conn,
        Number(employee.id),
        auth.id
      )
      const [deletedEmployee] = await conn.execute<ResultSetHeader>(
        'DELETE FROM employees WHERE id=?',
        [employee.id]
      )
      if (deletedEmployee.affectedRows !== 1) {
        throw new ApiError(409, 'Karyawan gagal dihapus tepat satu baris.')
      }

      const deletedRecords = cleanup.deletedRecords + 1

      await writeAudit(
        {
          auth,
          request: req,
          module: 'EMPLOYEES',
          siteId: Number(employee.siteId),
          action: 'DELETE',
          table: 'employees',
          recordId: Number(employee.id),
          recordUid: employee.uid,
          description: `Menghapus permanen data karyawan ${employee.employeeNumber} - ${employee.fullName}.`,
          reason: input.reason,
          beforeData: {
            employeeNumber: employee.employeeNumber,
            fullName: employee.fullName,
            site: employee.siteCode,
            dependencies: preview.dependencies,
            totalAffectedRecords: preview.totalAffectedRecords,
          },
          afterData: {
            employeeDeleted: true,
            deletedRecords,
            unlinkedRecords: cleanup.unlinkedRecords,
          },
        },
        conn
      )

      await conn.commit()
      res.json({
        deleted: true,
        employeeUid: employee.uid,
        employeeNumber: employee.employeeNumber,
        deletedRecords,
        unlinkedRecords: cleanup.unlinkedRecords,
      })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)

employeesRouter.get(
  '/:uid',
  requirePermission('employees.view'),
  async (req, res, next) => {
    try {
      const uid = routeParam(req.params.uid)
      const [rows] = await pool.query<RowDataPacket[]>(
        `${employeeSelect} WHERE e.uid=?`,
        [uid]
      )
      if (!rows[0]) throw new ApiError(404, 'Karyawan tidak ditemukan.')
      enforceSite(res.locals.auth, rows[0].site)
      const [links] = await pool.query<RowDataPacket[]>(
        `SELECT previous.uid previousEmployeeUid,previous.employee_number previousEmployeeNumber,ps.code previousSite,
                following.uid nextEmployeeUid,following.employee_number nextEmployeeNumber,ns.code nextSite
           FROM employees current_employee
           LEFT JOIN employees previous ON previous.id=current_employee.previous_employee_id
           LEFT JOIN sites ps ON ps.id=previous.current_site_id
           LEFT JOIN employees following ON following.previous_employee_id=current_employee.id
           LEFT JOIN sites ns ON ns.id=following.current_site_id
          WHERE current_employee.uid=?`, [uid]
      )
      const auth = res.locals.auth as AuthContext
      const visible = (site: unknown) => auth.roles.includes('SUPER_ADMIN') || auth.siteAccess.includes(String(site))
      const link = links[0]
      const assistance = (await currentSiteAssistances([String(rows[0].uid)])).get(String(rows[0].uid)) ?? null
      res.json({ ...mapEmployee(rows[0]), assistance,
        previousEmployeeUid: link && visible(link.previousSite) ? link.previousEmployeeUid ?? null : null,
        previousEmployeeNumber: link && visible(link.previousSite) ? link.previousEmployeeNumber ?? null : null,
        nextEmployeeUid: link && visible(link.nextSite) ? link.nextEmployeeUid ?? null : null,
        nextEmployeeNumber: link && visible(link.nextSite) ? link.nextEmployeeNumber ?? null : null,
      })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post('/:uid/rehire', requirePermission('employees.manage'), async (req, res, next) => {
  let conn: PoolConnection | undefined
  try {
    const body = z.object({ employee: employeeInput, confirmation: z.string().trim().min(1) }).strict().parse(req.body)
    const input = body.employee
    if (input.employeeStatus !== 'INACTIVE' || input.resignDate || input.resignReason || input.permanentDate) {
      throw new ApiError(422, 'Masuk kembali harus dimulai Nonaktif tanpa tanggal resign atau pengangkatan lama. Aktivasi mengikuti kontrak baru.')
    }
    const auth = res.locals.auth as AuthContext
    enforceSite(auth, input.site)
    const uid = routeParam(req.params.uid)
    const [sourceRows] = await pool.query<RowDataPacket[]>(
      `SELECT e.uid,COALESCE(e.identity_uid,e.uid) identityUid,s.code site FROM employees e JOIN sites s ON s.id=e.current_site_id WHERE e.uid=?`, [uid]
    )
    if (!sourceRows[0]) throw new ApiError(404, 'Karyawan tidak ditemukan.')
    enforceSite(auth, sourceRows[0].site)
    const identityUid = String(sourceRows[0].identityUid)
    const photoId = await fileId(input.photoUid)
    conn = await pool.getConnection()
    await conn.beginTransaction()
    await lockEmployeeIdentity(conn, identityUid)
    const [periodRows] = await conn.query<RowDataPacket[]>(
      `SELECT e.id,e.uid,e.employee_number employeeNumber,e.previous_employee_id previousEmployeeId,
              es.code employeeStatus,DATE_FORMAT(e.resign_date,'%Y-%m-%d') resignDate,s.code site
         FROM employees e JOIN employee_statuses es ON es.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id
        WHERE e.identity_uid=? OR e.uid=? ORDER BY e.id FOR UPDATE`, [identityUid, identityUid]
    )
    const source = periodRows.find(row => row.uid === uid)
    if (!source) throw new ApiError(409, 'Data karyawan berubah. Muat ulang sebelum melanjutkan.')
    enforceSite(auth, source.site)
    const periods = periodRows.map(row => ({ id: Number(row.id), employeeStatus: String(row.employeeStatus), resignDate: row.resignDate == null ? null : String(row.resignDate), previousEmployeeId: row.previousEmployeeId == null ? null : Number(row.previousEmployeeId) }))
    assertEmployeeRehireAllowed({ source: periods.find(row => row.id === Number(source.id))!, periods, joinDate: input.joinDate, joinDateTraining: input.joinDateTraining, joinDateBorong: input.joinDateBorong, confirmation: body.confirmation, employeeNumber: String(source.employeeNumber) })
    const ids = periods.map(row => row.id)
    const placeholders = ids.map(() => '?').join(',')
    const [contracts] = await conn.query<RowDataPacket[]>(`SELECT id FROM employee_contracts WHERE employee_id IN (${placeholders}) AND status IN ('DRAFT','SCHEDULED','ACTIVE') FOR UPDATE`, ids)
    if (contracts.length) throw new ApiError(409, 'Selesaikan atau batalkan kontrak lama yang masih terbuka sebelum masuk kembali.')
    const [mutations] = await conn.query<RowDataPacket[]>(`SELECT id FROM scheduled_employee_mutations WHERE employee_id IN (${placeholders}) AND status IN ('SCHEDULED','FAILED') FOR UPDATE`, ids)
    const [statusChanges] = await conn.query<RowDataPacket[]>(`SELECT id FROM scheduled_employee_status_changes WHERE employee_id IN (${placeholders}) AND status IN ('SCHEDULED','FAILED') FOR UPDATE`, ids)
    if (mutations.length || statusChanges.length) throw new ApiError(409, 'Selesaikan atau batalkan jadwal mutasi/status lama sebelum masuk kembali.')
    const created = await createEmployeeInTransaction(conn, input, auth, req, undefined, { identityUid, previousEmployeeId: Number(source.id) })
    if (photoId) await conn.execute('UPDATE employees SET photo_file_id=? WHERE uid=?', [photoId, created.uid])
    await writeAudit({ auth, request: req, action: 'OTHER', table: 'employees', recordUid: created.uid, description: `Mendaftarkan masuk kembali dari ${source.employeeNumber} menjadi ${created.employeeNumber}.`, afterData: { previousEmployeeUid: uid, employeeUid: created.uid } }, conn)
    await conn.commit()
    res.status(201).json(created)
  } catch (error) {
    if (conn) await conn.rollback()
    if (error instanceof EmployeeNumberSequenceExhaustedError) return next(new ApiError(422, error.message))
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return next(new ApiError(409, 'Pendaftaran masuk kembali sudah dibuat atau identitas sudah digunakan. Muat ulang data karyawan.'))
    next(error)
  } finally { conn?.release() }
})

employeesRouter.post(
  '/',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
      const input = employeeInput.parse(req.body)
      if (input.employeeStatus !== 'INACTIVE')
        throw new ApiError(
          422,
          'Karyawan baru harus dibuat dengan status Nonaktif. Buat dan aktifkan kontrak terlebih dahulu untuk mengaktifkannya.'
        )
      const auth = res.locals.auth as AuthContext
      const photoId = await fileId(input.photoUid)
      const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
        const created = await createEmployeeInTransaction(
          conn,
          input,
          auth,
          req
        )
        if (photoId)
          await conn.execute(
            'UPDATE employees SET photo_file_id=? WHERE uid=?',
            [photoId, created.uid]
          )
      await conn.commit()
      res.status(201).json({ uid: created.uid })
    } catch (error) {
      await conn.rollback()
      if (error instanceof EmployeeNumberSequenceExhaustedError) {
        throw new ApiError(422, error.message)
      }
      throw error
    } finally { conn.release() }
  } catch (error) { next(error) }
})

employeesRouter.post('/:uid/registration-correction', requirePermission('employees.manage'), async (req, res, next) => {
  try {
    const input = registrationCorrectionInput.parse(req.body)
    const auth = res.locals.auth as AuthContext
    const employee = await employeeAccess(routeParam(req.params.uid), auth)
    if (input.site !== employee.site) {
      throw new ApiError(422, 'Koreksi site belum tersedia karena berdampak ke Employee ID. Gunakan site yang sama.')
    }
    enforceSite(auth, input.site)
    const target = {
      ...input,
      department: input.department || employee.department || undefined,
      position: input.position || employee.position || undefined,
      workGroup: input.workGroup || employee.workGroup || undefined,
      productionModuleSectionUid: input.productionModuleSectionUid || employee.productionModuleSectionUid || undefined,
      employeeType: input.employeeType || employee.employeeType,
    }
    const refs = await references(target, employee.employeeStatus)
    const changed = !sameValue(target.site, employee.site)
      || !sameValue(target.joinDate, employee.joinDate)
      || !sameValue(target.department, employee.department)
      || !sameValue(target.position, employee.position)
      || !sameValue(target.workGroup, employee.workGroup)
      || !sameValue(target.employeeType, employee.employeeType)
      || !sameValue(target.productionModuleSectionUid, employee.productionModuleSectionUid)
    if (!changed) throw new ApiError(422, 'Tidak ada data registrasi yang berubah.')
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      await assertNoSiteAssistance(conn, Number(employee.id), '1000-01-01')
      await assertRegistrationCorrectionAllowed(conn, employee.id)
      const joinIssue = employeeJoinDateIssue({ ...target, joinDateTraining: employee.joinDateTraining, joinDateBorong: employee.joinDateBorong })
      if (joinIssue) throw new ApiError(422, joinIssue.message)
      const [histories] = await conn.query<RowDataPacket[]>(
        "SELECT id,uid FROM employee_employment_histories WHERE employee_id=? AND change_type='INITIAL' AND effective_to IS NULL FOR UPDATE",
        [employee.id]
      )
      const history = histories[0]
      if (!history) throw new ApiError(409, 'Histori registrasi awal tidak ditemukan.')
      const employeeNumber = target.joinDate === employee.joinDate
        ? employee.employeeNumber
        : await reserveEmployeeNumber(conn, {
            siteId: Number(refs.siteId),
            prefix: String(refs.employeeNumberPrefix),
            joinDate: target.joinDate,
          })
      await conn.execute(
        `UPDATE employees
         SET employee_number=?,join_date=?,employee_type_id=?,current_site_id=?,current_department_id=?,current_position_id=?,current_work_group_id=?,current_production_module_section_id=?,updated_by=?
         WHERE id=?`,
        [employeeNumber, target.joinDate, refs.typeId, refs.siteId, refs.departmentId, refs.positionId, refs.workGroupId, refs.productionModuleSectionId, auth.id, employee.id]
      )
      await conn.execute(
        `UPDATE employee_employment_histories
         SET effective_from=?,site_id=?,department_id=?,position_id=?,work_group_id=?,production_module_section_id=?,employee_type_id=?,notes=?,updated_by=?
         WHERE id=?`,
        [target.joinDate, refs.siteId, refs.departmentId, refs.positionId, refs.workGroupId, refs.productionModuleSectionId, refs.typeId, `Koreksi data registrasi: ${input.reason}`, auth.id, history.id]
      )
      await writeAudit({
        auth,
        request: req,
        siteId: refs.siteId,
        action: 'UPDATE',
        table: 'employees',
        recordId: employee.id,
        recordUid: employee.uid,
        description: `Koreksi data registrasi karyawan ${employee.employeeNumber}: tanggal bergabung ${employee.joinDate} menjadi ${target.joinDate}, Employee ID menjadi ${employeeNumber}.`,
      }, conn)
      await writeAudit({
        auth,
        request: req,
        siteId: refs.siteId,
        action: 'UPDATE',
        table: 'employee_employment_histories',
        recordId: history.id,
        recordUid: history.uid,
        description: `Koreksi histori registrasi awal karyawan ${employee.employeeNumber}: tanggal efektif menjadi ${target.joinDate}.`,
      }, conn)
      await conn.commit()
      res.status(204).end()
    } catch (error) {
      await conn.rollback()
      if (error instanceof EmployeeNumberSequenceExhaustedError) {
        throw new ApiError(422, error.message)
      }
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
        throw new ApiError(409, 'Employee ID untuk tanggal bergabung tersebut sudah digunakan. Silakan coba lagi.')
      }
      throw error
    } finally {
      conn.release()
    }
  } catch (error) { next(error) }
})

employeesRouter.patch('/:uid', requirePermission('employees.manage'), async (req, res, next) => {
  let conn: PoolConnection | undefined
  try {
    const input = employeeInput.parse(req.body); const auth = res.locals.auth as AuthContext; const uid = routeParam(req.params.uid); let current = await employeeAccess(uid, auth, true); enforceSite(auth, input.site); const photoId = await fileId(input.photoUid)
    conn = await pool.getConnection()
    await conn.beginTransaction()
    const identityUid = String(current.identityUid ?? uid)
    await lockEmployeeIdentity(conn, identityUid)
    current = await employeeAccess(uid, auth, true, conn, true)
    if (input.joinDate !== current.joinDate) throw new ApiError(422, 'Tanggal bergabung hanya dapat diubah melalui Koreksi Data Registrasi.')
    const joinDateTraining = input.joinDateTraining === undefined ? current.joinDateTraining : input.joinDateTraining
    const joinDateBorong = input.joinDateBorong === undefined ? current.joinDateBorong : input.joinDateBorong
    const joinIssue = employeeJoinDateIssue({ ...input, joinDateTraining, joinDateBorong })
    if (joinIssue) throw new ApiError(422, joinIssue.message)
    const pocokan = resolvePocokan(input, current)
    await claimEmployeeIdentityKeys(conn, { identityUid, nationalIdNumber: input.nationalIdNumber, email: input.email })
    await conn.execute(`UPDATE employees SET is_pocokan=?,origin_factory=?,full_name=?,nickname=?,national_id_number=?,family_card_number=?,gender=?,birth_place=?,birth_date=?,marital_status=?,religion=?,education_level=?,address=?,rtrw=?,kelurahan=?,kecamatan=?,city=?,province=?,postal_code=?,phone=?,email=?,emergency_contact_name=?,emergency_contact_phone=?,emergency_contact_relation=?,bank_name=?,bank_account_number=?,bank_account_name=?,tax_number=?,bpjs_health_number=?,bpjs_employment_number=?,join_date=?,join_date_training=IF(?,?,join_date_training),join_date_borong=IF(?,?,join_date_borong),permanent_date=?,photo_file_id=?,notes=IF(${legacyImportSql('employees')},JSON_SET(notes,'$.operationalNotes',?),?),updated_by=? WHERE id=?`, [pocokan.isPocokan,pocokan.originFactory,input.fullName,empty(input.nickname),empty(input.nationalIdNumber),empty(input.familyCardNumber),input.gender,empty(input.birthPlace),empty(input.birthDate),empty(input.maritalStatus),empty(input.religion),input.educationLevel,empty(input.address),empty(input.rtrw),empty(input.kelurahan),empty(input.kecamatan),empty(input.city),empty(input.province),empty(input.postalCode),empty(input.phone),empty(input.email),empty(input.emergencyContactName),empty(input.emergencyContactPhone),empty(input.emergencyContactRelation),empty(input.bankName),empty(input.bankAccountNumber),empty(input.bankAccountName),empty(input.taxNumber),empty(input.bpjsHealthNumber),empty(input.bpjsEmploymentNumber),input.joinDate,input.joinDateTraining !== undefined,input.joinDateTraining ?? null,input.joinDateBorong !== undefined,input.joinDateBorong ?? null,empty(input.permanentDate),photoId,employeeNoteInput(input.notes),employeeNoteInput(input.notes),auth.id,current.id])
    await writeAudit({ auth, request: req, siteId: current.siteId, action: 'UPDATE', table: 'employees', recordId: current.id, recordUid: uid, description: `Memperbarui karyawan ${current.employeeNumber}.`, beforeData: resolvePocokan({}, current), afterData: pocokan }, conn)
    await conn.commit()
    res.status(204).end()
  } catch (error) {
    if (conn) await conn.rollback()
    next(error)
  } finally { conn?.release() }
})

employeesRouter.get('/:uid/histories', requirePermission('employees.view'), async (req, res, next) => {
  try { const uid = routeParam(req.params.uid); await employeeAccess(uid, res.locals.auth); const [rows] = await pool.query<RowDataPacket[]>(`SELECT h.uid,e.uid employeeUid,e.full_name employeeName,e.employee_number employeeNumber,s.code site,d.name department,p.name position,w.name workGroup,pm.uid productionModuleUid,pm.name productionModule,ps.uid productionSectionUid,ps.name productionSection,et.code employeeType,es.code employeeStatus,DATE_FORMAT(h.effective_from,'%Y-%m-%d') effectiveFrom,DATE_FORMAT(h.effective_to,'%Y-%m-%d') effectiveTo,h.change_type changeType,h.reference_number referenceNumber,h.reason,h.notes,(h.effective_to IS NULL AND h.change_type IN ('TRANSFER','PROMOTION','DEMOTION','TYPE_CHANGE','DEPARTMENT_CHANGE','GROUP_CHANGE','PRODUCTION_ASSIGNMENT_CHANGE','OTHER') AND h.id=(SELECT MAX(latest.id) FROM employee_employment_histories latest WHERE latest.employee_id=h.employee_id)) canDelete FROM employee_employment_histories h JOIN employees e ON e.id=h.employee_id JOIN sites s ON s.id=h.site_id LEFT JOIN departments d ON d.id=h.department_id LEFT JOIN positions p ON p.id=h.position_id LEFT JOIN work_groups w ON w.id=h.work_group_id LEFT JOIN production_module_sections pms ON pms.id=h.production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id JOIN employee_types et ON et.id=h.employee_type_id JOIN employee_statuses es ON es.id=h.employee_status_id WHERE e.uid=? ORDER BY h.effective_from DESC`, [uid]); res.json(rows) } catch (error) { next(error) }
})
employeesRouter.get('/:uid/scheduled-mutations', requirePermission('employees.view'), async (req, res, next) => {
  try { const uid = routeParam(req.params.uid); await employeeAccess(uid, res.locals.auth); const [rows] = await pool.query<RowDataPacket[]>(`${scheduledMutationSelect} WHERE e.uid=? AND sm.status IN ('SCHEDULED','FAILED') ORDER BY sm.effective_from ASC`, [uid]); res.json(rows) } catch (error) { next(error) }
})

employeesRouter.delete(
  '/histories/:historyUid',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const input = mutationDeleteInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      const historyUid = routeParam(req.params.historyUid)
      await conn.beginTransaction()

      const [historyRows] = await conn.query<RowDataPacket[]>(
        `SELECT history.*,employee.uid employeeUid,
                employee.employee_number employeeNumber,
                employee.full_name employeeName,
                employee.current_site_id currentSiteId,
                employee.current_department_id currentDepartmentId,
                employee.current_position_id currentPositionId,
                employee.current_work_group_id currentWorkGroupId,
                employee.current_production_module_section_id currentProductionModuleSectionId,
                employee.employee_type_id currentEmployeeTypeId,
                employee.employee_status_id currentEmployeeStatusId,
                site.code siteCode,
                DATE_FORMAT(history.effective_from,'%Y-%m-%d') effectiveFrom
           FROM employee_employment_histories history
           JOIN employees employee ON employee.id=history.employee_id
           JOIN sites site ON site.id=history.site_id
          WHERE history.uid=?
          FOR UPDATE`,
        [historyUid]
      )
      const history = historyRows[0]
      if (!history) throw new ApiError(404, 'Data mutasi tidak ditemukan.')
      enforceSite(auth, String(history.siteCode))
      const deletableMutationTypes = new Set([
        'TRANSFER',
        'PROMOTION',
        'DEMOTION',
        'TYPE_CHANGE',
        'DEPARTMENT_CHANGE',
        'GROUP_CHANGE',
        'PRODUCTION_ASSIGNMENT_CHANGE',
        'OTHER',
      ])
      if (!deletableMutationTypes.has(String(history.change_type))) {
        throw new ApiError(
          422,
          history.change_type === 'INITIAL'
            ? 'Histori registrasi awal tidak dapat dihapus sebagai mutasi.'
            : 'Histori perubahan status dari lifecycle kontrak tidak dapat dihapus sebagai mutasi.'
        )
      }
      if (history.effective_to !== null) {
        throw new ApiError(409, 'Hanya mutasi terakhir yang masih berlaku yang dapat dihapus.')
      }

      const [latestRows] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM employee_employment_histories
          WHERE employee_id=? ORDER BY effective_from DESC,id DESC LIMIT 1 FOR UPDATE`,
        [history.employee_id]
      )
      if (Number(latestRows[0]?.id) !== Number(history.id)) {
        throw new ApiError(409, 'Mutasi ini bukan histori terakhir karyawan.')
      }

      const [previousRows] = await conn.query<RowDataPacket[]>(
        `SELECT previous.*,site.code siteCode,
                DATE_FORMAT(previous.effective_from,'%Y-%m-%d') effectiveFrom,
                DATE_FORMAT(previous.effective_to,'%Y-%m-%d') effectiveTo
           FROM employee_employment_histories previous
           JOIN sites site ON site.id=previous.site_id
          WHERE previous.employee_id=? AND previous.id<>?
            AND previous.effective_from<?
          ORDER BY previous.effective_from DESC,previous.id DESC
          LIMIT 1 FOR UPDATE`,
        [history.employee_id, history.id, history.effectiveFrom]
      )
      const previous = previousRows[0]
      if (!previous) {
        throw new ApiError(409, 'Kondisi penempatan sebelum mutasi tidak ditemukan.')
      }
      enforceSite(auth, String(previous.siteCode))
      await assertNoSiteAssistance(conn, Number(history.employee_id), String(history.effectiveFrom))
      const expectedPreviousEnd = addDays(String(history.effectiveFrom), -1)
      if (String(previous.effectiveTo ?? '') !== expectedPreviousEnd) {
        throw new ApiError(409, 'Rentang histori sebelum mutasi sudah berubah dan tidak aman dipulihkan.')
      }
      if (Number(previous.employee_status_id) !== Number(history.employee_status_id)) {
        throw new ApiError(409, 'Status kerja sudah berubah setelah mutasi. Gunakan mutasi koreksi agar kontrak dan status tetap selaras.')
      }

      const currentMatchesHistory =
        Number(history.currentSiteId) === Number(history.site_id) &&
        Number(history.currentDepartmentId ?? 0) === Number(history.department_id ?? 0) &&
        Number(history.currentPositionId ?? 0) === Number(history.position_id ?? 0) &&
        Number(history.currentWorkGroupId ?? 0) === Number(history.work_group_id ?? 0) &&
        Number(history.currentProductionModuleSectionId ?? 0) === Number(history.production_module_section_id ?? 0) &&
        Number(history.currentEmployeeTypeId) === Number(history.employee_type_id) &&
        Number(history.currentEmployeeStatusId) === Number(history.employee_status_id)
      if (!currentMatchesHistory) {
        throw new ApiError(409, 'Profil aktif karyawan sudah berubah setelah mutasi. Gunakan mutasi koreksi.')
      }

      const [references] = await conn.query<RowDataPacket[]>(
        `SELECT
          (SELECT COUNT(*) FROM scheduled_employee_mutations WHERE base_history_id=?) historyReferences,
          (SELECT COUNT(*) FROM scheduled_employee_mutations WHERE employee_id=? AND status IN ('SCHEDULED','FAILED')) openMutations,
          (SELECT COUNT(*) FROM scheduled_employee_status_changes WHERE employee_id=? AND status IN ('SCHEDULED','FAILED')) openStatusChanges,
          (SELECT COUNT(*) FROM attendance_records WHERE employee_id=? AND business_date>=?) attendanceRecords,
          (SELECT COUNT(*) FROM attendance_scan_events WHERE employee_id=? AND DATE(scanned_at)>=?) attendanceScans,
          (SELECT COUNT(*) FROM attendance_classification_requests WHERE employee_id=? AND end_date>=? AND approval_status IN ('PENDING','APPROVED')) attendanceClassifications,
          (SELECT COUNT(*) FROM production_transactions WHERE employee_id=? AND business_date>=?) productionTransactions,
          (SELECT COUNT(*) FROM payroll_employee_results result JOIN payroll_periods period ON period.id=result.payroll_period_id WHERE result.employee_id=? AND period.period_end>=?) payrollResults,
          (SELECT COUNT(*) FROM payroll_bpjs_monthly_settlements WHERE employee_id=? AND contribution_month>=DATE_FORMAT(?,'%Y-%m-01')) bpjsSettlements,
          (SELECT COUNT(*) FROM employee_shift_assignments assignment
             JOIN shifts shift_row ON shift_row.id=assignment.shift_id
            WHERE assignment.employee_id=? AND (
              assignment.effective_from>=? OR
              (shift_row.site_id<>? AND (assignment.effective_to IS NULL OR assignment.effective_to>=?))
            )) laterShiftAssignments,
          (SELECT COUNT(*) FROM employee_job_assignments assignment
            WHERE assignment.employee_id=? AND assignment.status='ACTIVE' AND (
              assignment.effective_from>=? OR
              (assignment.site_id<>? AND (assignment.effective_to IS NULL OR assignment.effective_to>=?))
            )) laterJobAssignments`,
        [
          history.id,
          history.employee_id,
          history.employee_id,
          history.employee_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          previous.site_id,
          history.effectiveFrom,
          history.employee_id,
          history.effectiveFrom,
          previous.site_id,
          history.effectiveFrom,
        ]
      )
      const dependency = references[0] ?? {}
      const blockerLabels: Array<[string, string]> = [
        ['historyReferences', 'jadwal yang memakai histori ini'],
        ['openMutations', 'mutasi terjadwal'],
        ['openStatusChanges', 'perubahan status terjadwal'],
        ['attendanceRecords', 'Attendance'],
        ['attendanceScans', 'scan Attendance'],
        ['attendanceClassifications', 'klasifikasi Attendance'],
        ['productionTransactions', 'transaksi Produksi'],
        ['payrollResults', 'hasil Payroll'],
        ['bpjsSettlements', 'settlement BPJS'],
        ['laterShiftAssignments', 'penugasan Shift baru'],
        ['laterJobAssignments', 'penugasan pekerjaan baru'],
      ]
      const blockers = blockerLabels.flatMap(([key, label]) => {
        const count = Number(dependency[key] ?? 0)
        return count > 0 ? [`${count} ${label}`] : []
      })
      if (blockers.length) {
        throw new ApiError(409, `Mutasi ${history.employeeNumber} belum aman dihapus karena terdapat ${blockers.join(', ')} sejak ${history.effectiveFrom}.`)
      }

      // Legacy mutation records do not retain the assignment's original end date.
      // An H-1 end date (even by the same actor) is not proof that this mutation
      // closed it. Never reopen an assignment by guessing its previous range.
      const [ambiguousAssignments] = await conn.query<RowDataPacket[]>(
        `SELECT
          (SELECT COUNT(*) FROM employee_shift_assignments assignment
             JOIN shifts shift_row ON shift_row.id=assignment.shift_id
            WHERE assignment.employee_id=? AND shift_row.site_id=?
              AND assignment.effective_to=?) ambiguousShifts,
          (SELECT COUNT(*) FROM employee_job_assignments assignment
            WHERE assignment.employee_id=? AND assignment.site_id=?
              AND assignment.status='ACTIVE' AND assignment.effective_to=?) ambiguousJobs,
          (SELECT COUNT(*) FROM employee_job_assignments assignment
            WHERE assignment.employee_id=? AND assignment.status='CANCELLED'
              AND assignment.effective_from>=?) cancelledFutureJobs`,
        [
          history.employee_id,
          previous.site_id,
          expectedPreviousEnd,
          history.employee_id,
          previous.site_id,
          expectedPreviousEnd,
          history.employee_id,
          history.effectiveFrom,
        ]
      )
      const ambiguous = ambiguousAssignments[0] ?? {}
      if (Number(ambiguous.ambiguousShifts) || Number(ambiguous.ambiguousJobs) || Number(ambiguous.cancelledFutureJobs)) {
        throw new ApiError(409, 'Mutasi tidak dapat dihapus karena tanggal akhir asli penugasan Shift/pekerjaan tidak dapat dipastikan. Periksa dan koreksi penugasan terlebih dahulu, atau gunakan mutasi koreksi. Tidak ada data yang diubah.')
      }
      const restoredShifts = { affectedRows: 0 }
      const restoredJobs = { affectedRows: 0 }

      const [appliedSchedules] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM scheduled_employee_mutations
          WHERE employee_id=? AND base_history_id=? AND status='APPLIED'
            AND effective_from=? AND change_type=?
            AND target_site_id=? AND target_employee_type_id=?
          FOR UPDATE`,
        [
          history.employee_id,
          previous.id,
          history.effectiveFrom,
          history.change_type,
          history.site_id,
          history.employee_type_id,
        ]
      )
      if (appliedSchedules.length > 1) {
        throw new ApiError(409, 'Jejak jadwal mutasi terapan ambigu dan tidak aman dipulihkan.')
      }
      if (appliedSchedules[0]) {
        await conn.execute(
          `UPDATE scheduled_employee_mutations
              SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP(3),updated_by=?
            WHERE id=? AND status='APPLIED'`,
          [auth.id, appliedSchedules[0].id]
        )
      }

      await conn.execute(
        `UPDATE employee_employment_histories
            SET effective_to=NULL,updated_by=?
          WHERE id=? AND effective_to=?`,
        [auth.id, previous.id, expectedPreviousEnd]
      )
      await conn.execute(
        `UPDATE employees
            SET employee_type_id=?,employee_status_id=?,current_site_id=?,
                current_department_id=?,current_position_id=?,current_work_group_id=?,
                current_production_module_section_id=?,updated_by=?
          WHERE id=?`,
        [
          previous.employee_type_id,
          previous.employee_status_id,
          previous.site_id,
          previous.department_id,
          previous.position_id,
          previous.work_group_id,
          previous.production_module_section_id,
          auth.id,
          history.employee_id,
        ]
      )
      const [deleted] = await conn.execute<ResultSetHeader>(
        'DELETE FROM employee_employment_histories WHERE id=? AND uid=? AND effective_to IS NULL',
        [history.id, historyUid]
      )
      if (Number(deleted.affectedRows) !== 1) {
        throw new ApiError(409, 'Mutasi berubah saat diproses. Muat ulang data dan coba lagi.')
      }

      await writeAudit(
        {
          auth,
          request: req,
          siteId: Number(previous.site_id),
          action: 'DELETE',
          table: 'employee_employment_histories',
          recordId: Number(history.id),
          recordUid: historyUid,
          description: `Menghapus mutasi terakhir ${history.employeeNumber} dan memulihkan kondisi sebelumnya.`,
          reason: input.reason,
          beforeData: {
            employeeNumber: history.employeeNumber,
            effectiveFrom: history.effectiveFrom,
            changeType: history.change_type,
            siteId: history.site_id,
          },
          afterData: {
            restoredHistoryUid: previous.uid,
            restoredSite: previous.siteCode,
            restoredShiftAssignments: Number(restoredShifts.affectedRows ?? 0),
            restoredJobAssignments: Number(restoredJobs.affectedRows ?? 0),
            cancelledScheduledMutation: Boolean(appliedSchedules[0]),
          },
        },
        conn
      )
      await conn.commit()
      res.json({
        deleted: true,
        restoredHistoryUid: String(previous.uid),
        restoredShiftAssignments: Number(restoredShifts.affectedRows ?? 0),
        restoredJobAssignments: Number(restoredJobs.affectedRows ?? 0),
      })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)

employeesRouter.get('/:uid/contracts', requirePermission('employees.view'), async (req, res, next) => {
  try { const uid = routeParam(req.params.uid); await employeeAccess(uid, res.locals.auth); const [rows] = await pool.query<RowDataPacket[]>(`${contractSelect()} WHERE e.uid=? ORDER BY c.start_date DESC`, [uid]); res.json(rows.map(mapContract)) } catch (error) { next(error) }
})
employeesRouter.get('/:uid/documents', requirePermission('employees.view'), async (req, res, next) => {
  try { const uid = routeParam(req.params.uid); await employeeAccess(uid, res.locals.auth); const [rows] = await pool.query<RowDataPacket[]>(`${documentSelect()} WHERE e.uid=? ORDER BY d.expiry_date`, [uid]); res.json(rows.map(mapDocument)) } catch (error) { next(error) }
})

employeesRouter.post('/:uid/mutations', requirePermission('employees.manage'), async (req, res, next) => {
  try {
    const input = mutationInput.parse(req.body); const today = businessDate(); if (input.effectiveFrom < today) throw new ApiError(422, 'Tanggal efektif mutasi tidak boleh lampau.'); if (input.effectiveFrom > today) throw new ApiError(422, 'Gunakan jadwalkan mutasi untuk tanggal masa depan.'); const auth = res.locals.auth as AuthContext; const employee = await employeeAccess(routeParam(req.params.uid), auth); validateMutationChange(input, employee); enforceSite(auth, input.site); const refs = await references(input, employee.employeeStatus); const uid = randomUUID(); const conn = await pool.getConnection()
    try {
      await conn.beginTransaction(); await assertNoSiteAssistance(conn, Number(employee.id), input.effectiveFrom); const [openSchedules] = await conn.query<RowDataPacket[]>("SELECT id FROM scheduled_employee_mutations WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE", [employee.id]); if (openSchedules[0]) throw new ApiError(409, 'Karyawan masih memiliki mutasi terjadwal yang belum diselesaikan.'); const [openStatusChanges] = await conn.query<RowDataPacket[]>("SELECT id FROM scheduled_employee_status_changes WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE", [employee.id]); if (openStatusChanges[0]) throw new ApiError(409, 'Karyawan masih memiliki status kerja terjadwal yang belum diselesaikan.'); if (input.employeeType !== employee.employeeType) await assertTypeChangeHasNoOpenContract(conn, employee.id); const [active] = await conn.query<RowDataPacket[]>("SELECT id,employee_status_id statusId,DATE_FORMAT(effective_from, '%Y-%m-%d') effectiveFrom FROM employee_employment_histories WHERE employee_id=? AND effective_to IS NULL FOR UPDATE", [employee.id])
      if (!active[0]) throw new ApiError(409, 'Histori penempatan aktif karyawan tidak ditemukan.')
      if (active[0] && input.effectiveFrom <= active[0].effectiveFrom) throw new ApiError(422, 'Tanggal efektif harus setelah histori aktif.')
      if (active[0]) await conn.execute('UPDATE employee_employment_histories SET effective_to=DATE_SUB(?,INTERVAL 1 DAY),updated_by=? WHERE id=?', [input.effectiveFrom,auth.id,active[0].id])
      await conn.execute(`INSERT INTO employee_employment_histories(uid,employee_id,site_id,department_id,position_id,work_group_id,production_module_section_id,employee_type_id,employee_status_id,effective_from,change_type,reference_number,reason,notes,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [uid,employee.id,refs.siteId,refs.departmentId,refs.positionId,refs.workGroupId,refs.productionModuleSectionId,refs.typeId,active[0].statusId,input.effectiveFrom,input.changeType,empty(input.referenceNumber),empty(input.reason),empty(input.notes),auth.id,auth.id])
      await conn.execute('UPDATE employees SET employee_type_id=?,current_site_id=?,current_department_id=?,current_position_id=?,current_work_group_id=?,current_production_module_section_id=?,updated_by=? WHERE id=?', [refs.typeId,refs.siteId,refs.departmentId,refs.positionId,refs.workGroupId,refs.productionModuleSectionId,auth.id,employee.id])
      await reconcileProductionAssignmentsAtEmploymentBoundary(conn, employee.id, input.effectiveFrom, auth.id)
      if (Number(refs.siteId) !== Number(employee.siteId)) {
        await reconcileShiftAssignmentsAtSiteBoundary(conn, {
          employeeId: Number(employee.id),
          targetSiteId: Number(refs.siteId),
          effectiveFrom: input.effectiveFrom,
          actorUserId: auth.id,
        })
      }
      await writeAudit({ auth, request: req, siteId: refs.siteId, action: 'CREATE', table: 'employee_employment_histories', recordUid: uid, description: `Mencatat mutasi ${input.changeType}.` }, conn); await conn.commit()
    } catch (error) { await conn.rollback(); throw error } finally { conn.release() }
    res.status(201).json({ uid })
  } catch (error) { next(error) }
})

employeesRouter.post('/mutations/batch', requirePermission('employees.manage'), async (req, res, next) => {
  try {
    const { items } = mutationBatchInput.parse(req.body)
    const auth = res.locals.auth as AuthContext
    const today = businessDate()
    const prepared = await Promise.all(
      items.map(async ({ employeeUid, input }) => {
        const employee = await employeeAccess(employeeUid, auth)
        validateMutationChange(input, employee)
        enforceSite(auth, input.site)
        const refs = await references(input, employee.employeeStatus)
        await assertHistoricalMutationSafe(
          async (sql,values) => {
            const [rows]=await pool.query<RowDataPacket[]>(sql,values)
            return rows
          },
          { employeeId:Number(employee.id),employeeNumber:String(employee.employeeNumber),effectiveFrom:input.effectiveFrom,targetSiteId:Number(refs.siteId) }
        )
        return { employeeUid, input, employee, refs }
      })
    )
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      const employeeUids = prepared.map((item) => item.employeeUid)
      const placeholders = employeeUids.map(() => '?').join(',')
      const [employees] = await conn.query<RowDataPacket[]>(
        `SELECT e.id,e.uid,e.employee_number employeeNumber,es.code employeeStatus,s.id siteId,s.code site
         FROM employees e
         JOIN employee_statuses es ON es.id=e.employee_status_id
         JOIN sites s ON s.id=e.current_site_id
         WHERE e.uid IN (${placeholders})
         ORDER BY e.id FOR UPDATE`,
        employeeUids
      )
      if (employees.length !== prepared.length) {
        throw new ApiError(404, 'Satu atau lebih karyawan tidak ditemukan.')
      }
      const employeeByUid = new Map(
        employees.map((employee) => [String(employee.uid), employee])
      )
      const employeeIds = employees.map((employee) => Number(employee.id))
      const employeeIdPlaceholders = employeeIds.map(() => '?').join(',')
      const [openSchedules] = await conn.query<RowDataPacket[]>(
        `SELECT employee_id employeeId
         FROM scheduled_employee_mutations
         WHERE employee_id IN (${employeeIdPlaceholders})
           AND status IN ('SCHEDULED','FAILED')
         ORDER BY employee_id FOR UPDATE`,
        employeeIds
      )
      if (openSchedules[0]) {
        const blocked = employees.find(
          (employee) => Number(employee.id) === Number(openSchedules[0].employeeId)
        )
        throw new ApiError(
          409,
          `Karyawan ${blocked?.employeeNumber ?? ''} masih memiliki mutasi terjadwal yang belum diselesaikan.`
        )
      }
      const [openStatusChanges] = await conn.query<RowDataPacket[]>(
        `SELECT employee_id employeeId
         FROM scheduled_employee_status_changes
         WHERE employee_id IN (${employeeIdPlaceholders})
           AND status IN ('SCHEDULED','FAILED')
         ORDER BY employee_id FOR UPDATE`,
        employeeIds
      )
      if (openStatusChanges[0]) {
        const blocked = employees.find(
          (employee) => Number(employee.id) === Number(openStatusChanges[0].employeeId)
        )
        throw new ApiError(
          409,
          `Karyawan ${blocked?.employeeNumber ?? ''} masih memiliki status kerja terjadwal yang belum diselesaikan.`
        )
      }
      const trainingTransitions = prepared.filter((item) =>
        item.employee.employeeType === 'TRAINING' && item.input.employeeType === 'BORONGAN'
        && item.input.effectiveFrom > businessDate()
      )
      for (const item of trainingTransitions) {
        if (item.input.site !== item.employee.site) throw new ApiError(422, 'Transisi Training ke Borongan terjadwal harus tetap pada site yang sama.')
        await assertTypeChangeContractBoundary(conn, Number(employeeByUid.get(item.employeeUid)?.id), 'TRAINING', 'BORONGAN', item.input.effectiveFrom)
      }
      const typeChangeEmployeeIds = prepared
        .filter((item) => item.input.employeeType !== item.employee.employeeType)
        .filter((item) => !trainingTransitions.includes(item))
        .map((item) => Number(employeeByUid.get(item.employeeUid)?.id))
      if (typeChangeEmployeeIds.length) {
        const [openContracts] = await conn.query<RowDataPacket[]>(
          `SELECT employee_id employeeId,contract_number contractNumber
           FROM employee_contracts
           WHERE employee_id IN (${typeChangeEmployeeIds.map(() => '?').join(',')})
             AND status IN ('DRAFT','SCHEDULED','ACTIVE')
           ORDER BY employee_id,id FOR UPDATE`,
          typeChangeEmployeeIds
        )
        if (openContracts[0]) {
          const blocked = employees.find((employee) => Number(employee.id) === Number(openContracts[0].employeeId))
          throw new ApiError(409, `Jenis karyawan ${blocked?.employeeNumber ?? ''} tidak dapat diubah selama kontrak ${openContracts[0].contractNumber} masih terbuka.`)
        }
      }
      const [activeHistories] = await conn.query<RowDataPacket[]>(
        `SELECT id,employee_id employeeId,employee_status_id statusId,DATE_FORMAT(effective_from,'%Y-%m-%d') effectiveFrom
         FROM employee_employment_histories
         WHERE employee_id IN (${employeeIdPlaceholders}) AND effective_to IS NULL
         ORDER BY employee_id,id FOR UPDATE`,
        employeeIds
      )
      const activeHistoryByEmployeeId = new Map(
        activeHistories.map((history) => [Number(history.employeeId), history])
      )
      const applied: string[] = []
      const scheduled: string[] = []

      for (const item of prepared) {
        const employee = employeeByUid.get(item.employeeUid)
        if (!employee) throw new ApiError(404, 'Karyawan tidak ditemukan.')
        enforceSite(auth, employee.site)
        enforceSite(auth, item.input.site)
        const active = activeHistoryByEmployeeId.get(Number(employee.id))
        if (!active) {
          throw new ApiError(
            409,
            `Histori penempatan aktif untuk ${employee.employeeNumber} tidak ditemukan.`
          )
        }
        await assertHistoricalMutationSafe(
          async (sql,values) => {
            const [rows]=await conn.query<RowDataPacket[]>(sql,values)
            return rows
          },
          { employeeId:Number(employee.id),employeeNumber:String(employee.employeeNumber),effectiveFrom:item.input.effectiveFrom,targetSiteId:Number(item.refs.siteId) }
        )
        const mutationUid = randomUUID()
        if (item.input.effectiveFrom <= today) {
          const timeline = await applyEffectiveMutationHistory(conn, {
            employeeId: Number(employee.id),
            employeeNumber: String(employee.employeeNumber),
            effectiveFrom: item.input.effectiveFrom,
            changeType: item.input.changeType,
            refs: item.refs,
            mutationUid,
            referenceNumber: item.input.referenceNumber,
            reason: item.input.reason,
            notes: item.input.notes,
            actorUserId: auth.id,
          })
          await conn.execute(
            'UPDATE employees SET employee_type_id=?,current_site_id=?,current_department_id=?,current_position_id=?,current_work_group_id=?,current_production_module_section_id=?,updated_by=? WHERE id=?',
            [
              item.refs.typeId,
              item.refs.siteId,
              item.refs.departmentId,
              item.refs.positionId,
              item.refs.workGroupId,
              item.refs.productionModuleSectionId,
              auth.id,
              employee.id,
            ]
          )
          await reconcileProductionAssignmentsAtEmploymentBoundary(
            conn,
            Number(employee.id),
            item.input.effectiveFrom,
            auth.id
          )
          if (item.input.changeType === 'TRANSFER') {
            await reconcileShiftAssignmentsAtSiteBoundary(conn, {
              employeeId: Number(employee.id),
              targetSiteId: Number(item.refs.siteId),
              effectiveFrom: item.input.effectiveFrom,
              actorUserId: auth.id,
            })
          }
          await writeAudit(
            {
              auth,
              request: req,
              siteId: item.refs.siteId,
              action: 'CREATE',
              table: 'employee_employment_histories',
              recordUid: mutationUid,
              description: `Mencatat mutasi batch ${item.input.changeType} untuk ${employee.employeeNumber}.`,
              afterData: {
                effectiveFrom: item.input.effectiveFrom,
                carriedForwardStatusHistories:
                  timeline.laterStatusHistories.length,
              },
            },
            conn
          )
            applied.push(item.employeeUid)
          } else {
            if (item.input.effectiveFrom <= String(active.effectiveFrom)) {
              throw new ApiError(
                422,
                `Tanggal efektif ${employee.employeeNumber} harus setelah histori aktif.`
              )
            }
            await conn.execute(
              `INSERT INTO scheduled_employee_mutations(uid,employee_id,base_history_id,target_site_id,target_department_id,target_position_id,target_work_group_id,target_production_module_section_id,target_employee_type_id,effective_from,change_type,reference_number,reason,notes,status,created_by,updated_by)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'SCHEDULED',?,?)`,
              [
                mutationUid,
                employee.id,
                active.id,
                item.refs.siteId,
                item.refs.departmentId,
                item.refs.positionId,
                item.refs.workGroupId,
                item.refs.productionModuleSectionId,
                item.refs.typeId,
                item.input.effectiveFrom,
                item.input.changeType,
                empty(item.input.referenceNumber),
                empty(item.input.reason),
                empty(item.input.notes),
                auth.id,
                auth.id,
              ]
            )
            await writeAudit(
              {
                auth,
                request: req,
                siteId: item.refs.siteId,
                action: 'CREATE',
                table: 'scheduled_employee_mutations',
                recordUid: mutationUid,
                description: `Menjadwalkan mutasi batch ${item.input.changeType} untuk ${employee.employeeNumber} pada ${item.input.effectiveFrom}.`,
              },
              conn
            )
            scheduled.push(item.employeeUid)
          }
        }
        await conn.commit()
        res
          .status(201)
          .json({ applied: applied.length, scheduled: scheduled.length })
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
        conn.release()
      }
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/:uid/scheduled-mutations',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const input = mutationInput.parse(req.body)
      const today = businessDate()
      if (input.effectiveFrom <= today)
        throw new ApiError(
          422,
          'Mutasi terjadwal harus memakai tanggal setelah hari ini.'
        )
      const auth = res.locals.auth as AuthContext
      const employee = await employeeAccess(routeParam(req.params.uid), auth)
      validateMutationChange(input, employee)
      enforceSite(auth, input.site)
      const refs = await references(input, employee.employeeStatus)
      const uid = randomUUID()
      const conn = await pool.getConnection()
      try {
        await conn.beginTransaction()
        await assertNoSiteAssistance(conn, Number(employee.id), input.effectiveFrom)
        const [open] = await conn.query<RowDataPacket[]>(
          "SELECT id FROM scheduled_employee_mutations WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE",
          [employee.id]
        )
        if (open[0])
          throw new ApiError(
            409,
            'Karyawan hanya dapat memiliki satu mutasi terjadwal yang belum diselesaikan.'
          )
        const [openStatusChanges] = await conn.query<RowDataPacket[]>(
          "SELECT id FROM scheduled_employee_status_changes WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE",
          [employee.id]
        )
        if (openStatusChanges[0])
          throw new ApiError(
            409,
            'Karyawan masih memiliki status kerja terjadwal yang belum diselesaikan.'
          )
        if (employee.employeeType === 'TRAINING' && input.employeeType === 'BORONGAN' && input.site !== employee.site)
          throw new ApiError(422, 'Transisi Training ke Borongan terjadwal harus tetap pada site yang sama.')
        if (input.employeeType !== employee.employeeType)
          await assertTypeChangeContractBoundary(conn, employee.id, employee.employeeType, input.employeeType, input.effectiveFrom)
        const [active] = await conn.query<RowDataPacket[]>(
          "SELECT id,DATE_FORMAT(effective_from,'%Y-%m-%d') effectiveFrom FROM employee_employment_histories WHERE employee_id=? AND effective_to IS NULL FOR UPDATE",
          [employee.id]
        )
        if (!active[0])
          throw new ApiError(
            409,
            'Histori penempatan aktif karyawan tidak ditemukan.'
          )
        if (input.effectiveFrom <= active[0].effectiveFrom)
          throw new ApiError(
            422,
            'Tanggal efektif harus setelah histori aktif.'
          )
        await conn.execute(
          `INSERT INTO scheduled_employee_mutations(uid,employee_id,base_history_id,target_site_id,target_department_id,target_position_id,target_work_group_id,target_production_module_section_id,target_employee_type_id,effective_from,change_type,reference_number,reason,notes,status,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'SCHEDULED',?,?)`,
          [
            uid,
            employee.id,
            active[0].id,
            refs.siteId,
            refs.departmentId,
            refs.positionId,
            refs.workGroupId,
            refs.productionModuleSectionId,
            refs.typeId,
            input.effectiveFrom,
            input.changeType,
            empty(input.referenceNumber),
            empty(input.reason),
            empty(input.notes),
            auth.id,
            auth.id,
          ]
        )
        await writeAudit(
          {
            auth,
            request: req,
            siteId: refs.siteId,
            action: 'CREATE',
            table: 'scheduled_employee_mutations',
            recordUid: uid,
            description: `Menjadwalkan mutasi ${input.changeType} pada ${input.effectiveFrom}.`,
          },
          conn
        )
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
        conn.release()
      }
      res.status(201).json({ uid })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.patch(
  '/scheduled-mutations/:scheduledUid',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const input = mutationInput.parse(req.body)
      const today = businessDate()
      if (input.effectiveFrom <= today)
        throw new ApiError(
          422,
          'Jadwal mutasi harus memakai tanggal setelah hari ini.'
        )
      const auth = res.locals.auth as AuthContext
      const scheduleUid = routeParam(req.params.scheduledUid)
      const [existingRows] = await pool.query<RowDataPacket[]>(
        `SELECT sm.id,sm.employee_id employeeId,e.uid employeeUid,es.code employeeStatus,s.code sourceSite FROM scheduled_employee_mutations sm JOIN employees e ON e.id=sm.employee_id JOIN employee_statuses es ON es.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id WHERE sm.uid=?`,
        [scheduleUid]
      )
      const existing = existingRows[0]
      if (!existing)
        throw new ApiError(404, 'Mutasi terjadwal tidak ditemukan.')
      const employee = await employeeAccess(existing.employeeUid, auth)
      validateMutationChange(input, employee)
      enforceSite(auth, existing.sourceSite)
      enforceSite(auth, input.site)
      const refs = await references(input, existing.employeeStatus)
      const conn = await pool.getConnection()
      try {
        await conn.beginTransaction()
        const [locked] = await conn.query<RowDataPacket[]>(
          'SELECT id,status FROM scheduled_employee_mutations WHERE id=? FOR UPDATE',
          [existing.id]
        )
        if (!locked[0] || !['SCHEDULED', 'FAILED'].includes(locked[0].status))
          throw new ApiError(409, 'Mutasi terjadwal ini tidak dapat diubah.')
        await assertNoLinkedTransitionContract(conn, scheduleUid)
        if (employee.employeeType === 'TRAINING' && input.employeeType === 'BORONGAN' && input.site !== employee.site)
          throw new ApiError(422, 'Transisi Training ke Borongan terjadwal harus tetap pada site yang sama.')
        if (input.employeeType !== employee.employeeType)
          await assertTypeChangeContractBoundary(conn, existing.employeeId, employee.employeeType, input.employeeType, input.effectiveFrom, { mutationUid: scheduleUid })
        const [active] = await conn.query<RowDataPacket[]>(
          "SELECT id,DATE_FORMAT(effective_from,'%Y-%m-%d') effectiveFrom FROM employee_employment_histories WHERE employee_id=? AND effective_to IS NULL FOR UPDATE",
          [existing.employeeId]
        )
        if (!active[0])
          throw new ApiError(
            409,
            'Histori penempatan aktif karyawan tidak ditemukan.'
          )
        if (input.effectiveFrom <= active[0].effectiveFrom)
          throw new ApiError(
            422,
            'Tanggal efektif harus setelah histori aktif.'
          )
        await conn.execute(
          `UPDATE scheduled_employee_mutations SET base_history_id=?,target_site_id=?,target_department_id=?,target_position_id=?,target_work_group_id=?,target_production_module_section_id=?,target_employee_type_id=?,effective_from=?,change_type=?,reference_number=?,reason=?,notes=?,status='SCHEDULED',failure_reason=NULL,updated_by=? WHERE id=?`,
          [
            active[0].id,
            refs.siteId,
            refs.departmentId,
            refs.positionId,
            refs.workGroupId,
            refs.productionModuleSectionId,
            refs.typeId,
            input.effectiveFrom,
            input.changeType,
            empty(input.referenceNumber),
            empty(input.reason),
            empty(input.notes),
            auth.id,
            existing.id,
          ]
        )
        await writeAudit(
          {
            auth,
            request: req,
            siteId: refs.siteId,
            action: 'UPDATE',
            table: 'scheduled_employee_mutations',
            recordUid: scheduleUid,
            description: `Memperbarui jadwal mutasi menjadi ${input.effectiveFrom}.`,
          },
          conn
        )
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
        conn.release()
      }
      res.status(204).end()
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/scheduled-mutations/:scheduledUid/retry',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const uid = routeParam(req.params.scheduledUid)
      const [rows] = await pool.query<RowDataPacket[]>(`${scheduledMutationSelect} WHERE sm.uid=?`, [uid])
      if (!rows[0]) throw new ApiError(404, 'Mutasi terjadwal tidak ditemukan.')
      enforceSite(res.locals.auth, rows[0].sourceSite)
      enforceSite(res.locals.auth, rows[0].site)
      res.json(await retryScheduledMutation(uid, res.locals.auth))
    } catch (error) { next(error) }
  }
)

employeesRouter.post(
  '/scheduled-mutations/:scheduledUid/cancel',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const scheduleUid = routeParam(req.params.scheduledUid)
      const conn = await pool.getConnection()
      try {
        await conn.beginTransaction()
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT sm.id,sm.status,e.current_site_id siteId,s.code site FROM scheduled_employee_mutations sm JOIN employees e ON e.id=sm.employee_id JOIN sites s ON s.id=e.current_site_id WHERE sm.uid=? FOR UPDATE`,
          [scheduleUid]
        )
        const schedule = rows[0]
        if (!schedule)
          throw new ApiError(404, 'Mutasi terjadwal tidak ditemukan.')
        enforceSite(auth, schedule.site)
        if (!['SCHEDULED', 'FAILED'].includes(schedule.status))
          throw new ApiError(
            409,
            'Mutasi terjadwal ini tidak dapat dibatalkan.'
          )
        await assertNoLinkedTransitionContract(conn, scheduleUid)
        await conn.execute(
          "UPDATE scheduled_employee_mutations SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP(3),updated_by=? WHERE id=?",
          [auth.id, schedule.id]
        )
        await writeAudit(
          {
            auth,
            request: req,
            siteId: schedule.siteId,
            action: 'UPDATE',
            table: 'scheduled_employee_mutations',
            recordUid: scheduleUid,
            description: 'Membatalkan mutasi terjadwal.',
          },
          conn
        )
        await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
        conn.release()
      }
      res.status(204).end()
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/contracts/:contractUid/scheduled-status-changes',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const input = scheduledStatusChangeInput.parse(req.body)
      const conn = await pool.getConnection()
      try {
        await conn.beginTransaction()
        const uid = await scheduleContractStatusChangeOnConnection(conn,
          { ...input, contractUid: routeParam(req.params.contractUid) }, res.locals.auth, req)
        await conn.commit()
        res.status(201).json({ uid })
      } catch (error) { await conn.rollback(); throw error }
      finally { conn.release() }
    } catch (error) { next(error) }
  }
)

for (const preview of [true, false]) {
  employeesRouter.post(
    preview ? '/contracts/batch/status-change-preview' : '/contracts/batch/status-change',
    requirePermission('employees.manage'),
    async (req, res, next) => {
      try {
        const input = batchContractStatusChangeInput.parse(req.body)
        res.json(await batchContractStatusChange(input.items, res.locals.auth, preview))
      } catch (error) { next(error) }
    }
  )
}

employeesRouter.patch(
  '/scheduled-status-changes/:scheduledUid',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
    const input = scheduledStatusChangeInput.parse(req.body)
    const today = businessDate()
      if (input.effectiveDate <= today)
        throw new ApiError(
          422,
          'Jadwal status kerja harus memakai tanggal setelah hari ini.'
        )
      const auth = res.locals.auth as AuthContext
      const uid = routeParam(req.params.scheduledUid)
      const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT sc.id,sc.status,DATE_FORMAT(c.end_date,'%Y-%m-%d') contractEndDate,e.current_site_id siteId,s.code site FROM scheduled_employee_status_changes sc JOIN employees e ON e.id=sc.employee_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN employee_contracts c ON c.id=sc.contract_id WHERE sc.uid=? FOR UPDATE`,
          [uid]
        )
        const schedule = rows[0]
        if (!schedule)
          throw new ApiError(404, 'Jadwal status kerja tidak ditemukan.')
        enforceSite(auth, schedule.site)
        if (!['SCHEDULED', 'FAILED'].includes(schedule.status))
          throw new ApiError(409, 'Jadwal status kerja ini tidak dapat diubah.')
        assertScheduledStatusWithinContract(
          input.effectiveDate,
          schedule.contractEndDate
        )
        await conn.execute(
          "UPDATE scheduled_employee_status_changes SET action=?,effective_date=?,reason=?,status='SCHEDULED',failure_reason=NULL,updated_by=? WHERE id=?",
          [
            input.action,
            input.effectiveDate,
            input.reason,
            auth.id,
            schedule.id,
          ]
        )
        await writeAudit(
          {
            auth,
            request: req,
            siteId: schedule.siteId,
            action: 'UPDATE',
            table: 'scheduled_employee_status_changes',
            recordUid: uid,
            description: `Memperbarui jadwal status kerja menjadi ${input.effectiveDate}.`,
          },
          conn
        )
      await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
        conn.release()
      }
    res.status(204).end()
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/scheduled-status-changes/:scheduledUid/cancel',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
      const auth = res.locals.auth as AuthContext
      const uid = routeParam(req.params.scheduledUid)
      const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT sc.id,sc.status,e.current_site_id siteId,s.code site FROM scheduled_employee_status_changes sc JOIN employees e ON e.id=sc.employee_id JOIN sites s ON s.id=e.current_site_id WHERE sc.uid=? FOR UPDATE`,
          [uid]
        )
        const schedule = rows[0]
        if (!schedule)
          throw new ApiError(404, 'Jadwal status kerja tidak ditemukan.')
        enforceSite(auth, schedule.site)
        if (!['SCHEDULED', 'FAILED'].includes(schedule.status))
          throw new ApiError(
            409,
            'Jadwal status kerja ini tidak dapat dibatalkan.'
          )
        await conn.execute(
          "UPDATE scheduled_employee_status_changes SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP(3),updated_by=? WHERE id=?",
          [auth.id, schedule.id]
        )
        await writeAudit(
          {
            auth,
            request: req,
            siteId: schedule.siteId,
            action: 'UPDATE',
            table: 'scheduled_employee_status_changes',
            recordUid: uid,
            description: 'Membatalkan jadwal status kerja.',
          },
          conn
        )
      await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
        conn.release()
      }
    res.status(204).end()
    } catch (error) {
      next(error)
    }
  }
)

function renewalSourceSelect(sourceContractUids: string[]) {
  return `SELECT c.id,c.uid sourceContractUid,c.employee_id employeeId,c.contract_number sourceContractNumber,c.status sourceStatus,DATE_FORMAT(c.start_date,'%Y-%m-%d') sourceStartDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') sourceEndDate,DATE_FORMAT(DATE_ADD(c.end_date,INTERVAL 1 DAY),'%Y-%m-%d') proposedStartDate,DATE_FORMAT(DATE_SUB(DATE_ADD(DATE_ADD(c.end_date,INTERVAL 1 DAY),INTERVAL 12 MONTH),INTERVAL 1 DAY),'%Y-%m-%d') proposedEndDate,ct.code contractType,ct.is_active contractTypeActive,e.uid employeeUid,e.employee_number employeeNumber,e.full_name employeeName,es.code employeeStatus,et.code employeeType,s.id siteId,s.code site,p.name position,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,
    (SELECT COUNT(*) FROM employee_contracts newer WHERE newer.employee_id=c.employee_id AND newer.status<>'CANCELLED' AND (newer.start_date>c.start_date OR (newer.start_date=c.start_date AND newer.id>c.id))) newerContracts,
    (SELECT COUNT(*) FROM employee_contracts open_contract WHERE open_contract.employee_id=c.employee_id AND open_contract.id<>c.id AND open_contract.status IN ('DRAFT','SCHEDULED','ACTIVE')) openContracts,
    (SELECT COUNT(*) FROM employee_contracts overlapping WHERE overlapping.employee_id=c.employee_id AND overlapping.id<>c.id AND overlapping.status<>'CANCELLED' AND overlapping.start_date<=DATE_SUB(DATE_ADD(DATE_ADD(c.end_date,INTERVAL 1 DAY),INTERVAL 12 MONTH),INTERVAL 1 DAY) AND COALESCE(CASE WHEN overlapping.status='TERMINATED' THEN COALESCE(overlapping.terminated_at,overlapping.end_date) ELSE overlapping.end_date END,'9999-12-31')>=DATE_ADD(c.end_date,INTERVAL 1 DAY)) overlappingContracts,
    (SELECT COUNT(*) FROM scheduled_employee_status_changes scheduled_status WHERE scheduled_status.employee_id=c.employee_id AND scheduled_status.status IN ('SCHEDULED','FAILED')) openStatusSchedules,
    (SELECT COUNT(*) FROM scheduled_employee_mutations scheduled_mutation WHERE scheduled_mutation.employee_id=c.employee_id AND scheduled_mutation.status IN ('SCHEDULED','FAILED')) openMutationSchedules,
    (SELECT COUNT(*) FROM employee_employment_histories later_history WHERE later_history.employee_id=c.employee_id AND later_history.effective_from>DATE_ADD(c.end_date,INTERVAL 1 DAY)) laterHistories
    FROM employee_contracts c JOIN contract_types ct ON ct.id=c.contract_type_id JOIN employees e ON e.id=c.employee_id JOIN employee_statuses es ON es.id=e.employee_status_id JOIN employee_types et ON et.id=e.employee_type_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN positions p ON p.id=e.current_position_id WHERE c.uid IN (${sourceContractUids.map(() => '?').join(',')})`
}

function renewalSourceIssues(row: RowDataPacket, today: string) {
  const issues: string[] = []
  if (String(row.sourceStatus) !== 'EXPIRED') issues.push('Kontrak sumber bukan berstatus Berakhir.')
  if (!row.sourceEndDate || String(row.sourceEndDate) >= today) issues.push('Tanggal akhir kontrak sumber belum berlalu.')
  if (Number(row.newerContracts) > 0) issues.push('Kontrak sumber bukan kontrak terakhir karyawan.')
  if (Number(row.openContracts) > 0) issues.push('Karyawan masih memiliki kontrak Draft, Dijadwalkan, atau Aktif lain.')
  if (Number(row.overlappingContracts) > 0) issues.push('Periode perpanjangan bertumpang tindih dengan kontrak lain.')
  if (['RESIGNED', 'LEAVE'].includes(String(row.employeeStatus))) issues.push('Status karyawan tidak dapat diperpanjang melalui kontrak.')
  if (Number(row.contractTypeActive) !== 1 || !isContractTypeAllowed(String(row.contractType))) issues.push('Tipe kontrak sumber tidak aktif atau tidak valid.')
  else if (!isContractEmployeeTypeCombinationAllowed(String(row.contractType), String(row.employeeType))) issues.push(contractEmployeeTypeRuleMessage())
  if (Number(row.openStatusSchedules) > 0) issues.push('Ada perubahan status kerja terjadwal yang belum selesai.')
  if (Number(row.openMutationSchedules) > 0) issues.push('Ada mutasi terjadwal yang belum selesai.')
  if (Number(row.laterHistories) > 0) issues.push('Ada histori penempatan yang lebih baru dari awal perpanjangan.')
  return issues
}

function renewalPreviewItems(sourceContractUids: string[], rows: RowDataPacket[], auth: AuthContext) {
  const today = businessDate()
  const byUid = new Map(rows.map((row) => [String(row.sourceContractUid), row]))
  return sourceContractUids.map((sourceContractUid) => {
    const row = byUid.get(sourceContractUid)
    if (!row) return { sourceContractUid, valid: false, issues: ['Kontrak sumber tidak ditemukan.'] }
    enforceSite(auth, String(row.site))
    const issues = renewalSourceIssues(row, today)
    return { sourceContractUid, sourceContractNumber: String(row.sourceContractNumber), employeeUid: String(row.employeeUid), employeeNumber: String(row.employeeNumber), employeeName: String(row.employeeName), employeeType: String(row.employeeType), employeeStatus: String(row.employeeStatus), site: String(row.site), position: row.position ? String(row.position) : undefined, contractType: String(row.contractType), sourceStartDate: String(row.sourceStartDate), sourceEndDate: row.sourceEndDate ? String(row.sourceEndDate) : undefined, proposed: { contractType: String(row.contractType), startDate: row.proposedStartDate ? String(row.proposedStartDate) : undefined, endDate: row.proposedEndDate ? String(row.proposedEndDate) : undefined, notes: `Perpanjangan kontrak ${row.sourceContractNumber}.` }, valid: issues.length === 0, issues }
  })
}

async function createDraftContract(
  conn: PoolConnection,
  auth: AuthContext,
  request: Request,
  employeeUid: string,
  input: z.infer<typeof contractCreateInput>,
  knownRenewalSource?: { uid: string; contractNumber: string }
) {
  const uid = randomUUID()
  const [employees] = await conn.query<RowDataPacket[]>(
    "SELECT e.id,e.uid,e.employee_number employeeNumber,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,et.code employeeType,s.id siteId,s.code site,p.name position FROM employees e JOIN employee_types et ON et.id=e.employee_type_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN positions p ON p.id=e.current_position_id WHERE e.uid=? FOR UPDATE",
    [employeeUid]
  )
  let employee = employees[0]
  if (!employee) throw new ApiError(404, 'Karyawan tidak ditemukan.')
  enforceSite(auth, employee.site)
  const trainingTransition = employee.employeeType === 'TRAINING' && input.contractType === 'PKWT'
    ? await resolveScheduledTrainingTransition(conn, Number(employee.id), input.startDate)
    : undefined
  if (trainingTransition) {
    if (input.renewalSourceContractUid || knownRenewalSource)
      throw new ApiError(422, 'PKWT transisi dibuat dari jadwal mutasi, bukan perpanjangan kontrak Training.')
    enforceSite(auth, trainingTransition.site)
    await assertNoLinkedTransitionContract(conn, trainingTransition.mutationUid)
    employee = { ...employee, employeeType: trainingTransition.employeeType, site: trainingTransition.site,
      siteId: trainingTransition.siteId, position: trainingTransition.position }
  }
  let renewalSource = knownRenewalSource
  if (!renewalSource && input.renewalSourceContractUid) {
    const [sourceRows] = await conn.query<RowDataPacket[]>(
      renewalSourceSelect([input.renewalSourceContractUid]),
      [input.renewalSourceContractUid]
    )
    const source = sourceRows[0]
    if (!source || Number(source.employeeId) !== Number(employee.id)) {
      throw new ApiError(
        422,
        'Kontrak sumber perpanjangan tidak ditemukan untuk karyawan ini.'
      )
    }
    const issues = renewalSourceIssues(source, businessDate())
    if (issues.length) {
      throw new ApiError(
        409,
        `Kontrak sumber tidak dapat diperpanjang. ${issues[0]}`
      )
    }
    if (
      !source.sourceEndDate ||
      input.startDate <= String(source.sourceEndDate)
    ) {
      throw new ApiError(
        422,
        'Tanggal mulai perpanjangan harus setelah tanggal akhir kontrak sumber.'
      )
    }
    renewalSource = {
      uid: String(source.sourceContractUid),
      contractNumber: String(source.sourceContractNumber),
    }
  }
  await assertNoOpenScheduledStatusChange(conn, employee.id)
  const contractTypeCode = input.contractType
  const [contractTypes] = await conn.query<RowDataPacket[]>(
    'SELECT id,code FROM contract_types WHERE code=? AND is_active=1 FOR UPDATE',
    [contractTypeCode]
  )
  const contractType = contractTypes[0]
  if (!contractType) throw new ApiError(422, 'Tipe kontrak tidak valid atau tidak aktif.')
  if (!isContractTypeAllowed(contractType.code)) throw new ApiError(422, contractTypeRuleMessage())
  if (!isContractEmployeeTypeCombinationAllowed(contractType.code, employee.employeeType)) {
    throw new ApiError(422, contractEmployeeTypeRuleMessage())
  }
  const [sequences] = await conn.query<RowDataPacket[]>(
    'SELECT COALESCE(MAX(sequence_number), 0) + 1 nextSequence FROM employee_contracts WHERE employee_id=?',
    [employee.id]
  )
  const sequenceNumber = Number(sequences[0]?.nextSequence ?? 1)
  const contractNumberSequence = await nextContractNumberSequence(
    conn,
    employee.site,
    input.startDate
  )
  const contractNumber = formatContractNumber(
    contractType.code,
    employee.site,
    contractNumberSequence,
    input.startDate
  )
  await assertContractRules(
    conn,
    employee.id,
    contractType.code,
    input.startDate,
    input.endDate,
    undefined,
    employee.joinDate
  )
  await conn.execute(
    `INSERT INTO employee_contracts(uid,employee_id,contract_number,contract_type_id,sequence_number,start_date,end_date,signed_date,status,position_name_snapshot,site_name_snapshot,issued_file_id,notes,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      uid,
      employee.id,
      contractNumber,
      contractType.id,
      sequenceNumber,
      input.startDate,
      empty(input.endDate),
      empty(input.signedDate),
      'DRAFT',
      employee.position,
      `Site ${employee.site}`,
      await fileId(input.issuedFileUid),
      empty(input.notes),
      auth.id,
      auth.id,
    ]
  )
  if (trainingTransition) {
    await conn.execute('UPDATE employee_contracts SET terms_json=? WHERE uid=?', [JSON.stringify(trainingTransition.termsJson), uid])
  }
  await writeAudit({
    auth,
    request,
    siteId: employee.siteId,
    action: 'CREATE',
    table: 'employee_contracts',
    recordUid: uid,
    description: renewalSource ? `Membuat draft perpanjangan ${contractNumber} dari ${renewalSource.contractNumber}.` : `Menambah kontrak ${contractNumber}.`,
    afterData: trainingTransition ? { scheduledMutationUid: trainingTransition.mutationUid, sourceContractUid: trainingTransition.sourceContractUid }
      : renewalSource ? { renewalSourceContractUid: renewalSource.uid, renewalSourceContractNumber: renewalSource.contractNumber } : undefined,
  }, conn)
  return { uid, employeeUid: String(employee.uid), contractNumber }
}

employeesRouter.post('/contracts/batch', requirePermission('employees.manage'), async (req, res, next) => {
  const conn = await pool.getConnection()
  let contractNumberLockAcquired = false
  try {
    const { items } = contractBatchInput.parse(req.body)
    const auth = res.locals.auth as AuthContext
    await conn.beginTransaction()
    await acquireContractNumberLock(conn)
    contractNumberLockAcquired = true
    const created = []
    for (const item of items) {
      created.push(
        await createDraftContract(conn, auth, req, item.employeeUid, {
          ...item.input,
          signedDate: undefined,
        })
      )
    }
    await conn.commit()
    res.status(201).json({ created })
  } catch (error) {
    await conn.rollback()
    next(error)
  } finally {
    let connectionDestroyed = false
    if (contractNumberLockAcquired) {
  try {
          await releaseContractNumberLock(conn)
        } catch {
          conn.destroy()
          connectionDestroyed = true
        }
      }
      if (!connectionDestroyed) conn.release()
    }
  }
)

employeesRouter.post(
  '/contracts/batch/renewal-preview',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const { sourceContractUids } = contractRenewalSourceInput.parse(req.body)
      const [rows] = await pool.query<RowDataPacket[]>(
        renewalSourceSelect(sourceContractUids),
        sourceContractUids
      )
      const items = renewalPreviewItems(
        sourceContractUids,
        rows,
        res.locals.auth as AuthContext
      )
      const blockers = [...new Set(items.flatMap((item) => item.issues))]
      const ready = items.filter((item) => item.valid).length
      res.json({
        canCreate: ready === items.length,
        total: items.length,
        ready,
        blocked: items.length - ready,
        items,
        blockers,
      })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/contracts/batch/renew',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    let contractNumberLockAcquired = false
    try {
      const { items } = contractRenewalBatchInput.parse(req.body)
      const sourceContractUids = items.map((item) => item.sourceContractUid)
      const auth = res.locals.auth as AuthContext
      await conn.beginTransaction()
      await acquireContractNumberLock(conn)
      contractNumberLockAcquired = true
      const [sourceLocks] = await conn.query<RowDataPacket[]>(
        `SELECT c.id,c.employee_id employeeId FROM employee_contracts c WHERE c.uid IN (${sourceContractUids.map(() => '?').join(',')}) ORDER BY c.employee_id,c.id FOR UPDATE`,
        sourceContractUids
      )
      const employeeIds = [
        ...new Set(sourceLocks.map((row) => Number(row.employeeId))),
      ]
      if (employeeIds.length) {
        await conn.query(
          `SELECT id FROM employees WHERE id IN (${employeeIds.map(() => '?').join(',')}) ORDER BY id FOR UPDATE`,
          employeeIds
        )
        await conn.query(
          `SELECT id FROM employee_contracts WHERE employee_id IN (${employeeIds.map(() => '?').join(',')}) ORDER BY employee_id,id FOR UPDATE`,
          employeeIds
        )
        await conn.query(
          `SELECT id FROM scheduled_employee_status_changes WHERE employee_id IN (${employeeIds.map(() => '?').join(',')}) AND status IN ('SCHEDULED','FAILED') ORDER BY employee_id,id FOR UPDATE`,
          employeeIds
        )
        await conn.query(
          `SELECT id FROM scheduled_employee_mutations WHERE employee_id IN (${employeeIds.map(() => '?').join(',')}) AND status IN ('SCHEDULED','FAILED') ORDER BY employee_id,id FOR UPDATE`,
          employeeIds
        )
      }
      const [sourceRows] = await conn.query<RowDataPacket[]>(
        renewalSourceSelect(sourceContractUids),
        sourceContractUids
      )
      const previewItems = renewalPreviewItems(
        sourceContractUids,
        sourceRows,
        auth
      )
      const invalidItems = previewItems.filter((item) => !item.valid)
      if (invalidItems.length)
        throw new ApiError(
          409,
          `Perpanjangan dibatalkan karena ${invalidItems.length} kontrak tidak valid. ${invalidItems[0]?.issues[0] ?? 'Kontrak sumber tidak lagi memenuhi syarat.'}`
        )
      const sourceByUid = new Map(
        sourceRows.map((row) => [String(row.sourceContractUid), row])
      )
      for (const item of items) {
        const source = sourceByUid.get(item.sourceContractUid)!
        if (item.input.startDate <= String(source.sourceEndDate))
          throw new ApiError(
            422,
            `Tanggal mulai perpanjangan ${source.sourceContractNumber} harus setelah tanggal akhir kontrak sumber.`
          )
        await assertContractRules(
          conn,
          Number(source.employeeId),
          item.input.contractType,
          item.input.startDate,
          item.input.endDate,
          undefined,
          String(source.joinDate)
        )
      }
      const created = []
      for (const item of items) {
        const source = sourceByUid.get(item.sourceContractUid)!
        const contract = await createDraftContract(
          conn,
          auth,
          req,
          String(source.employeeUid),
          { ...item.input, signedDate: undefined },
          {
            uid: item.sourceContractUid,
            contractNumber: String(source.sourceContractNumber),
          }
        )
        created.push({ ...contract, sourceContractUid: item.sourceContractUid })
      }
      await conn.commit()
      res.status(201).json({ created })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      let connectionDestroyed = false
      if (contractNumberLockAcquired) {
        try {
          await releaseContractNumberLock(conn)
        } catch {
          conn.destroy()
          connectionDestroyed = true
    }
    }
    if (!connectionDestroyed) conn.release()
  }
  }
)

employeesRouter.post(
  '/contracts/batch/activation-preview',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const { contractUids } = contractBatchActivationInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      const today = businessDate()
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT c.uid,c.contract_number contractNumber,c.status,c.terms_json termsJson,
                DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,
                DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,
                e.uid employeeUid,e.employee_number employeeNumber,
                e.full_name employeeName,es.code employeeStatus,
                et.code employeeType,ct.code contractType,s.code site,
                (SELECT COUNT(*) FROM employee_contracts active
                  WHERE active.employee_id=c.employee_id
                    AND active.id<>c.id AND active.status='ACTIVE'
                    AND active.start_date<=?
                    AND (active.end_date IS NULL OR active.end_date>=?)) otherActiveContracts,
                (SELECT COUNT(*) FROM scheduled_employee_status_changes scheduled
                  WHERE scheduled.employee_id=c.employee_id
                    AND scheduled.status IN ('SCHEDULED','FAILED')) openStatusSchedules,
                (SELECT COUNT(*) FROM employee_employment_histories later
                  WHERE later.employee_id=c.employee_id
                    AND later.effective_from>c.start_date) laterHistories
           FROM employee_contracts c
           JOIN contract_types ct ON ct.id=c.contract_type_id
           JOIN employees e ON e.id=c.employee_id
           JOIN employee_statuses es ON es.id=e.employee_status_id
           JOIN employee_types et ON et.id=e.employee_type_id
           JOIN sites s ON s.id=e.current_site_id
          WHERE c.uid IN (${contractUids.map(() => '?').join(',')})`,
        [today, today, ...contractUids]
      )
      const byUid = new Map(rows.map((row) => [String(row.uid), row]))
      const items = contractUids.map((uid) => {
        const row = byUid.get(uid)
        if (!row) {
          return {
            uid,
            valid: false,
            issues: ['Kontrak tidak ditemukan.'],
          }
        }
        enforceSite(auth, String(row.site))
        const issues: string[] = []
        if (!['DRAFT', 'SCHEDULED'].includes(String(row.status))) {
          issues.push('Status kontrak bukan Draft atau Dijadwalkan.')
        }
        if (String(row.startDate) > today) {
          issues.push('Tanggal mulai kontrak masih di masa depan.')
        }
        if (row.endDate && String(row.endDate) < today) {
          issues.push('Periode kontrak sudah berakhir.')
        }
        if (['RESIGNED', 'LEAVE'].includes(String(row.employeeStatus))) {
          issues.push('Status karyawan tidak dapat diaktifkan melalui kontrak.')
        }
        if (
          !isContractEmployeeTypeCombinationAllowed(
            String(row.contractType),
            transitionMetadata(row.termsJson) ? 'BORONGAN' : String(row.employeeType)
          )
        ) {
          issues.push(contractEmployeeTypeRuleMessage())
        }
        if (Number(row.otherActiveContracts) > 0) {
          issues.push('Masih ada kontrak aktif lain yang berlaku.')
        }
        if (Number(row.openStatusSchedules) > 0) {
          issues.push('Ada perubahan status kerja terjadwal yang belum selesai.')
        }
        if (Number(row.laterHistories) > 0) {
          issues.push('Ada histori penempatan yang lebih baru dari tanggal mulai kontrak.')
        }
        const valid = issues.length === 0
        return {
          uid,
          contractNumber: row.contractNumber,
          employeeUid: row.employeeUid,
          employeeNumber: row.employeeNumber,
          employeeName: row.employeeName,
          contractType: row.contractType,
          startDate: row.startDate,
          endDate: row.endDate ?? undefined,
          status: row.status,
          valid,
          issues,
        }
      })
      const blockers = items
        .filter((item) => !item.valid)
        .flatMap((item) => item.issues)
      const itemRows = items.map((item) => ({
        ...item,
        action: item.valid ? ('ACTIVATE' as const) : ('BLOCKED' as const),
        reason: item.valid ? undefined : item.issues.join(' '),
      }))
      res.json({
        canActivate: blockers.length === 0,
        total: itemRows.length,
        ready: itemRows.filter((item) => item.action === 'ACTIVATE').length,
        scheduled: 0,
        items: itemRows,
        blockers: [...new Set(blockers)],
      })
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/contracts/batch/activate',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const { contractUids } = contractBatchActivationInput.parse(req.body)
      const result = await activateContractsBatch(
        contractUids,
        res.locals.auth as AuthContext
      )
      res.json(result)
    } catch (error) {
      next(error)
    }
  }
)

employeesRouter.post(
  '/:uid/contracts',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
      const input = contractCreateInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      const conn = await pool.getConnection()
    let uid = ''
    let contractNumberLockAcquired = false
    try {
      await conn.beginTransaction()
      await acquireContractNumberLock(conn)
      contractNumberLockAcquired = true
        const created = await createDraftContract(
          conn,
          auth,
          req,
          routeParam(req.params.uid),
          input
        )
      uid = created.uid
      await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
      let connectionDestroyed = false
      if (contractNumberLockAcquired) {
          try {
            await releaseContractNumberLock(conn)
          } catch {
            conn.destroy()
            connectionDestroyed = true
          }
      }
      if (!connectionDestroyed) conn.release()
    }
    res.status(201).json({ uid })
    } catch (error) {
      next(error)
    }
  }
)
employeesRouter.patch(
  '/contracts/:contractUid',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  try {
    const input = contractUpdateInput.parse(req.body)
    const auth = res.locals.auth as AuthContext
    const contractUid = routeParam(req.params.contractUid)
    const conn = await pool.getConnection()
    let contractNumberLockAcquired = false
    try {
      await conn.beginTransaction()
      await acquireContractNumberLock(conn)
      contractNumberLockAcquired = true
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT c.id,c.uid,c.employee_id,c.contract_number,c.sequence_number,c.status,c.site_name_snapshot siteNameSnapshot,c.terms_json termsJson,ct.code contractType,et.code employeeType,DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,DATE_FORMAT(c.signed_date,'%Y-%m-%d') signedDate,c.notes,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,s.id siteId,s.code site FROM employee_contracts c JOIN contract_types ct ON ct.id=c.contract_type_id JOIN employees e ON e.id=c.employee_id JOIN employee_types et ON et.id=e.employee_type_id JOIN sites s ON s.id=e.current_site_id WHERE c.uid=? FOR UPDATE`,
          [contractUid]
        )
      const contract = rows[0]
      if (!contract) throw new ApiError(404, 'Kontrak tidak ditemukan.')
      enforceSite(auth, contract.site)
        const linkedTransition = transitionMetadata(contract.termsJson)
        if (linkedTransition) {
          if (input.contractType !== 'PKWT' || input.startDate !== linkedTransition.effectiveFrom)
            throw new ApiError(409, 'Jenis dan tanggal mulai PKWT terkait mutasi tidak dapat diubah. Batalkan PKWT dan siapkan ulang dari jadwal mutasi.')
          if (contract.employeeType === 'TRAINING') {
            const projection = await resolveScheduledTrainingTransition(conn, Number(contract.employee_id), input.startDate)
            const expected = projection.termsJson.scheduledTrainingTransition
            if (Object.entries(expected).some(([key, value]) => value !== linkedTransition[key as keyof typeof linkedTransition]))
              throw new ApiError(409, 'Jadwal mutasi terkait PKWT sudah berubah. Batalkan dan siapkan ulang PKWT.')
            contract.employeeType = projection.employeeType
          }
        }
        if (['EXPIRED', 'TERMINATED', 'CANCELLED'].includes(contract.status))
          throw new ApiError(409, 'Kontrak final tidak dapat diubah.')
        if (
          !['DRAFT', 'SCHEDULED'].includes(contract.status) &&
          input.contractType !== contract.contractType
        )
          throw new ApiError(
            422,
            'Jenis kontrak hanya dapat diubah saat status Draft atau Dijadwalkan.'
          )
        if (
          contract.status === 'ACTIVE' &&
          (input.startDate !== contract.startDate ||
            (input.endDate ?? null) !== (contract.endDate ?? null))
        )
          throw new ApiError(
            422,
            'Periode kontrak aktif tidak dapat diubah. Terminasi kontrak lama lalu buat kontrak baru.'
          )
        const [types] = await conn.query<RowDataPacket[]>(
          'SELECT id,code FROM contract_types WHERE code=? AND is_active=1 FOR UPDATE',
          [input.contractType]
        )
      const type = types[0]
        if (!type)
          throw new ApiError(422, 'Tipe kontrak tidak valid atau tidak aktif.')
        if (!isContractTypeAllowed(type.code))
          throw new ApiError(422, contractTypeRuleMessage())
        if (
          !isContractEmployeeTypeCombinationAllowed(
            type.code,
            contract.employeeType
          )
        ) {
        throw new ApiError(422, contractEmployeeTypeRuleMessage())
      }
        await assertNoOpenScheduledStatusChange(
          conn,
          contract.employee_id,
          contract.id
        )
        await assertContractRules(
          conn,
          contract.employee_id,
          type.code,
          input.startDate,
          input.endDate,
          contract.id,
          contract.joinDate
        )
      const contractNumberSite = contractNumberSiteFromSnapshot(
        contract.siteNameSnapshot,
        contract.site
      )
        const preservedContractNumberSequence =
          canPreserveContractNumberSequence(
        contract.contract_number,
        contractNumberSite,
        input.startDate
      )
        const contractNumberSequence =
          preservedContractNumberSequence ??
          (await nextContractNumberSequence(
        conn,
        contractNumberSite,
        input.startDate
          ))
        const contractNumber =
          contract.status === 'ACTIVE'
        ? contract.contract_number
            : formatContractNumber(
                type.code,
                contractNumberSite,
                contractNumberSequence,
                input.startDate
              )
        await conn.execute(
          "UPDATE employee_contracts SET contract_number=?,contract_type_id=?,start_date=?,end_date=?,signed_date=?,issued_file_id=?,notes=?,terms_json=JSON_REMOVE(COALESCE(terms_json,JSON_OBJECT()), '$.contractPrintV1', '$.contractPrintV2'),updated_by=? WHERE id=?",
          [
            contractNumber,
            type.id,
            input.startDate,
            empty(input.endDate),
            empty(input.signedDate),
            await fileId(input.issuedFileUid),
            empty(input.notes),
            auth.id,
            contract.id,
          ]
        )
        await synchronizeActiveContractAfterEdit(
          conn,
          {
            id: contract.id,
            uid: contract.uid,
            employeeId: contract.employee_id,
            siteId: contract.siteId,
            status: contract.status,
            startDate: input.startDate,
            endDate: input.endDate,
          },
          auth
        )
        await writeAudit(
          {
        auth,
        request: req,
        siteId: contract.siteId,
        action: 'UPDATE',
        table: 'employee_contracts',
        recordId: contract.id,
        recordUid: contractUid,
        description: `Memperbarui kontrak ${contractNumber}.`,
        beforeData: {
          contractNumber: contract.contract_number,
          contractType: contract.contractType,
          startDate: contract.startDate,
          endDate: contract.endDate,
          signedDate: contract.signedDate,
          notes: contract.notes,
        },
        afterData: {
          contractNumber,
          contractType: input.contractType,
          startDate: input.startDate,
          endDate: input.endDate ?? null,
          signedDate: input.signedDate ?? null,
          notes: input.notes ?? null,
        },
          },
          conn
        )
      await conn.commit()
      } catch (error) {
        await conn.rollback()
        throw error
      } finally {
      let connectionDestroyed = false
      if (contractNumberLockAcquired) {
          try {
            await releaseContractNumberLock(conn)
          } catch {
            conn.destroy()
            connectionDestroyed = true
          }
      }
      if (!connectionDestroyed) conn.release()
    }
    res.status(204).end()
    } catch (error) {
      next(error)
    }
  }
)
employeesRouter.delete(
  '/contracts/:contractUid',
  requirePermission('employees.manage'),
  async (req, res, next) => {
  const conn = await pool.getConnection()
  try {
    const auth = res.locals.auth as AuthContext
    const contractUid = routeParam(req.params.contractUid)
    await conn.beginTransaction()
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT c.id,c.uid,c.contract_number contractNumber,c.status,
              DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,
              DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,
              e.uid employeeUid,e.employee_number employeeNumber,
              s.id siteId,s.code site
         FROM employee_contracts c
         JOIN employees e ON e.id=c.employee_id
         JOIN sites s ON s.id=e.current_site_id
        WHERE c.uid=? FOR UPDATE`,
      [contractUid]
    )
    const contract = rows[0]
    if (!contract) throw new ApiError(404, 'Kontrak tidak ditemukan.')
    enforceSite(auth, contract.site)
    if (!['DRAFT', 'CANCELLED'].includes(String(contract.status))) {
        throw new ApiError(
          409,
          'Hanya kontrak berstatus Draft atau Dibatalkan yang dapat dihapus.'
        )
      }
      await writeAudit(
        {
          auth,
          request: req,
          siteId: Number(contract.siteId),
          action: 'DELETE',
          table: 'employee_contracts',
          recordId: Number(contract.id),
          recordUid: contractUid,
          description: `Menghapus kontrak ${contract.contractNumber}.`,
          reason: 'Kontrak Draft atau Dibatalkan dihapus oleh pengguna.',
          beforeData: {
            employeeUid: contract.employeeUid,
            employeeNumber: contract.employeeNumber,
            contractNumber: contract.contractNumber,
            status: contract.status,
            startDate: contract.startDate,
            endDate: contract.endDate ?? null,
          },
        },
        conn
      )
      await conn.execute(
        'DELETE FROM employee_contract_lifecycle_events WHERE contract_id=?',
        [contract.id]
      )
      await conn.execute('DELETE FROM employee_contracts WHERE id=?', [
        contract.id,
      ])
      await conn.commit()
      res.status(204).end()
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)
employeesRouter.post(
  '/contracts/:contractUid/:action',
  requirePermission('employees.manage'),
  async (req, res, next) => {
    try {
      const action = z
        .enum([
          'schedule',
          'activate',
          'terminate',
          'resign',
          'cancel',
          'cancel_activation',
          'close_expired_terminate',
          'close_expired_resign',
          'resolve_active_conflict',
        ])
        .parse(req.params.action)
      const input = z
        .object({
          effectiveDate: z.string().date().optional(),
          reason: z.string().trim().min(1).max(500).optional(),
        })
        .parse(req.body)
      const contractUid = routeParam(req.params.contractUid)
      if (action === 'cancel_activation') {
        res.json(
          await cancelActiveContractActivation(
            contractUid,
            input,
            res.locals.auth,
            { ip: req.ip, userAgent: req.get('user-agent') }
          )
        )
        return
      }
      if (
        action === 'close_expired_terminate' ||
        action === 'close_expired_resign'
      ) {
        res.json(
          await closeExpiredContractEmployeeStatus(
            contractUid,
            action,
            input,
            res.locals.auth
          )
        )
        return
      }
      if (action === 'resolve_active_conflict') {
        res.json(
          await resolveActiveContractConflict(
            contractUid,
            input,
            res.locals.auth
          )
        )
        return
      }
      res.json(
        await transitionContract(contractUid, action, input, res.locals.auth)
      )
    } catch (error) {
      next(error)
    }
  }
)
// Lock the parent first, matching employee cleanup/mutation lock order.
async function documentEmployee(conn: PoolConnection, auth: AuthContext, employeeUid: string) {
  const [rows] = await conn.query<RowDataPacket[]>(
    'SELECT e.id,s.id siteId,s.code site FROM employees e JOIN sites s ON s.id=e.current_site_id WHERE e.uid=? FOR UPDATE',
    [employeeUid]
  )
  if (!rows[0]) throw new ApiError(404, 'Karyawan tidak ditemukan.')
  enforceSite(auth, rows[0].site)
  return rows[0]
}
async function documentFileId(conn: PoolConnection, uid: string) {
  const [rows] = await conn.query<RowDataPacket[]>('SELECT id FROM files WHERE uid=?', [uid])
  if (!rows[0]) throw new ApiError(422, 'File tidak ditemukan.')
  return Number(rows[0].id)
}
function documentValues(input: z.infer<typeof documentInput>, fileId: number | null) {
  return [input.documentType, empty(input.documentNumber), input.name, fileId,
    empty(input.issuedDate), empty(input.expiryDate), input.status, empty(input.notes),
    input.externalUrl ? googleDriveDocument(input.externalUrl)!.url : null]
}
employeesRouter.post(
  '/:uid/documents',
  requirePermission('documents.manage'),
  async (req, res, next) => {
    let conn: PoolConnection | undefined
    try {
      const input = documentCreateInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      conn = await pool.getConnection()
      await conn.beginTransaction()
      const employee = await documentEmployee(conn, auth, routeParam(req.params.uid))
      // The existing unique public UID also acts as the creation operation key.
      const uid = input.idempotencyKey ?? randomUUID()
      const [existing] = await conn.query<RowDataPacket[]>(
        `SELECT employee_id employeeId,document_type documentType,document_number documentNumber,
          name,file_id fileId,DATE_FORMAT(issued_date,'%Y-%m-%d') issuedDate,
          DATE_FORMAT(expiry_date,'%Y-%m-%d') expiryDate,status,notes,external_url externalUrl
         FROM employee_documents WHERE uid=? FOR UPDATE`, [uid]
      )
      const values = documentValues(input, input.fileUid ? await documentFileId(conn, input.fileUid) : null)
      if (existing[0]) {
        const row = existing[0]
        const stored = [row.documentType, row.documentNumber, row.name, row.fileId == null ? null : Number(row.fileId),
          row.issuedDate, row.expiryDate, row.status, row.notes, row.externalUrl]
        if (Number(row.employeeId) !== Number(employee.id) || JSON.stringify(stored) !== JSON.stringify(values)) {
          throw new ApiError(409, 'Kunci penyimpanan dokumen sudah digunakan untuk data berbeda. Muat ulang dokumen yang tersimpan sebelum mengubahnya.')
        }
        await conn.commit()
        res.status(200).json({ uid })
        return
      }
      await conn.execute(
        'INSERT INTO employee_documents(uid,employee_id,document_type,document_number,name,file_id,issued_date,expiry_date,status,notes,external_url,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [uid, employee.id, ...values, auth.id, auth.id]
      )
      await writeAudit({ auth, request: req, siteId: employee.siteId, action: 'CREATE',
        table: 'employee_documents', recordUid: uid, description: `Menambah dokumen ${input.name}.`,
      }, conn)
      await conn.commit()
      res.status(201).json({ uid })
    } catch (error) {
      if (conn) await conn.rollback()
      next(error)
    } finally { conn?.release() }
  }
)
employeesRouter.patch(
  '/documents/:documentUid',
  requirePermission('documents.manage'),
  async (req, res, next) => {
    let conn: PoolConnection | undefined
    try {
      const input = documentInput.parse(req.body)
      const auth = res.locals.auth as AuthContext
      const documentUid = routeParam(req.params.documentUid)
      conn = await pool.getConnection()
      await conn.beginTransaction()
      const [owners] = await conn.query<RowDataPacket[]>(
        'SELECT e.uid FROM employees e WHERE e.id=(SELECT employee_id FROM employee_documents WHERE uid=?)', [documentUid]
      )
      if (!owners[0]) throw new ApiError(404, 'Dokumen tidak ditemukan.')
      const employee = await documentEmployee(conn, auth, String(owners[0].uid))
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM employee_documents WHERE uid=? AND employee_id=? FOR UPDATE', [documentUid, employee.id]
      )
      if (!rows[0]) throw new ApiError(404, 'Dokumen tidak ditemukan.')
      const values = documentValues(input, input.fileUid ? await documentFileId(conn, input.fileUid) : null)
      await conn.execute(
        'UPDATE employee_documents SET document_type=?,document_number=?,name=?,file_id=?,issued_date=?,expiry_date=?,status=?,notes=?,external_url=?,updated_by=? WHERE id=?',
        [...values, auth.id, rows[0].id]
      )
      await writeAudit({ auth, request: req, siteId: employee.siteId, action: 'UPDATE',
        table: 'employee_documents', recordId: rows[0].id, recordUid: documentUid,
        description: `Memperbarui dokumen ${input.name}.`,
      }, conn)
      await conn.commit()
      res.status(204).end()
    } catch (error) {
      if (conn) await conn.rollback()
      next(error)
    } finally { conn?.release() }
  }
)

function contractFrom() {
  return `FROM employee_contracts c JOIN contract_types ct ON ct.id=c.contract_type_id JOIN employees e ON e.id=c.employee_id JOIN employee_statuses currentEs ON currentEs.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id LEFT JOIN files f ON f.id=c.issued_file_id`
}
function contractCoverageFrom() {
  return `FROM employees e JOIN employee_types et ON et.id=e.employee_type_id JOIN employee_statuses es ON es.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id LEFT JOIN employee_contracts c ON c.employee_id=e.id AND c.status<>'CANCELLED' AND NOT EXISTS(SELECT 1 FROM employee_contracts newer WHERE newer.employee_id=e.id AND newer.status<>'CANCELLED' AND (newer.start_date>c.start_date OR (newer.start_date=c.start_date AND newer.id>c.id))) LEFT JOIN contract_types ct ON ct.id=c.contract_type_id LEFT JOIN files f ON f.id=c.issued_file_id`
}
function contractSelect() {
  return `SELECT c.id internalContractId,c.uid,e.uid employeeUid,e.full_name employeeName,et.code employeeType,currentEs.code employeeStatus,s.code site,pm.name productionModule,ps.name productionSection,c.contract_number contractNumber,ct.code contractType,c.sequence_number sequenceNumber,DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,DATE_FORMAT(c.signed_date,'%Y-%m-%d') signedDate,c.status,DATE_FORMAT(c.terminated_at,'%Y-%m-%d') terminatedAt,c.termination_reason terminationReason,c.position_name_snapshot positionNameSnapshot,c.site_name_snapshot siteNameSnapshot,c.salary_or_rate_notes salaryOrRateNotes,c.notes,c.terms_json termsJson,NOT EXISTS(SELECT 1 FROM employee_contracts newer WHERE newer.employee_id=c.employee_id AND newer.status<>'CANCELLED' AND (newer.start_date>c.start_date OR (newer.start_date=c.start_date AND newer.id>c.id))) isLatestForEmployee,(SELECT COUNT(*) FROM employee_contracts activeContract WHERE activeContract.employee_id=c.employee_id AND activeContract.status='ACTIVE' AND activeContract.start_date<=DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+07:00')) AND (activeContract.end_date IS NULL OR activeContract.end_date>=DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+07:00')))) activeValidContractCount,0 isMissingContract,0 isCoverageIssue,f.uid issuedFileUid,f.original_name issuedFileName,f.mime_type issuedFileMimeType,f.size_bytes issuedFileSizeBytes,f.extension issuedFileExtension,f.storage_path issuedFilePath ${contractFrom()} JOIN employee_types et ON et.id=e.employee_type_id`
}
function contractCoverageSelect() {
  return `SELECT COALESCE(c.uid,e.uid) uid,e.uid employeeUid,e.full_name employeeName,et.code employeeType,es.code employeeStatus,s.code site,pm.name productionModule,ps.name productionSection,COALESCE(c.contract_number,'Belum ada kontrak') contractNumber,COALESCE(ct.code,'MISSING') contractType,COALESCE(c.sequence_number,0) sequenceNumber,DATE_FORMAT(c.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,DATE_FORMAT(c.signed_date,'%Y-%m-%d') signedDate,COALESCE(c.status,'MISSING') status,DATE_FORMAT(c.terminated_at,'%Y-%m-%d') terminatedAt,c.termination_reason terminationReason,c.position_name_snapshot positionNameSnapshot,c.site_name_snapshot siteNameSnapshot,c.salary_or_rate_notes salaryOrRateNotes,c.notes,c.terms_json termsJson,1 isLatestForEmployee,(SELECT COUNT(*) FROM employee_contracts activeContract WHERE activeContract.employee_id=e.id AND activeContract.status='ACTIVE' AND activeContract.start_date<=DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+07:00')) AND (activeContract.end_date IS NULL OR activeContract.end_date>=DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+07:00')))) activeValidContractCount,(c.id IS NULL) isMissingContract,1 isCoverageIssue,f.uid issuedFileUid,f.original_name issuedFileName,f.mime_type issuedFileMimeType,f.size_bytes issuedFileSizeBytes,f.extension issuedFileExtension,f.storage_path issuedFilePath ${contractCoverageFrom()}`
}
function mapContract(row: RowDataPacket) {
  const {
    internalContractId: _internalContractId,
    issuedFileUid,
    issuedFileName,
    issuedFileMimeType,
    issuedFileSizeBytes,
    issuedFileExtension,
    issuedFilePath,
    employeeName,
    site,
    employeeType: currentEmployeeType,
    termsJson,
    employeeStatus,
    isLatestForEmployee,
    activeValidContractCount,
    isMissingContract,
    isCoverageIssue,
    ...contract
  } = row
  const transition = transitionMetadata(termsJson)
  const employeeType = transition ? 'BORONGAN' : currentEmployeeType
  const today = businessDate()
  const endDate = String(contract.endDate ?? '')
  const isExpiringWithin7Days =
    contract.status === 'ACTIVE' &&
    endDate >= today &&
    endDate <= addBusinessDays(today, 7)
  const isExpiringWithin14Days =
    contract.status === 'ACTIVE' &&
    endDate >= today &&
    endDate <= addBusinessDays(today, 14)
  const isExpiredWithin14Days =
    contract.status === 'EXPIRED' &&
    endDate >= addBusinessDays(today, -14) &&
    endDate < today
  const isExpiredWithin30Days =
    contract.status === 'EXPIRED' &&
    endDate >= addBusinessDays(today, -30) &&
    endDate < today
  const isExpiredWithin60Days =
    contract.status === 'EXPIRED' &&
    endDate >= addBusinessDays(today, -60) &&
    endDate < today
  return {
    ...contract,
    notes: contractNotesForDisplay(contract.notes),
    employeeName,
    site,
    employeeType,
    employeeStatus,
    isLatestForEmployee: Boolean(isLatestForEmployee),
    activeValidContractCount: Number(activeValidContractCount ?? 0),
    isMissingContract: Boolean(isMissingContract),
    isCoverageIssue: Boolean(isCoverageIssue),
    isExpiringWithin7Days,
    isExpiringWithin14Days,
    isExpiredWithin14Days,
    isExpiredWithin30Days,
    isExpiredWithin60Days,
    issuedFile: issuedFileUid
      ? {
          uid: issuedFileUid,
          originalName: issuedFileName,
          mimeType: issuedFileMimeType,
          sizeBytes: Number(issuedFileSizeBytes),
          extension: issuedFileExtension,
          url: fileUrl(issuedFilePath),
        }
      : undefined,
  }
}
function parseAuditData(value: unknown) {
  if (!value) return undefined
  if (typeof value === 'object') return value
  if (typeof value !== 'string') return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}
function addBusinessDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
function documentFrom() {
  return `FROM employee_documents d JOIN employees e ON e.id=d.employee_id JOIN sites s ON s.id=e.current_site_id LEFT JOIN files f ON f.id=d.file_id`
}
function documentSelect() {
  return `SELECT d.uid,e.uid employeeUid,e.full_name employeeName,s.code site,d.document_type documentType,d.document_number documentNumber,d.name,DATE_FORMAT(d.issued_date,'%Y-%m-%d') issuedDate,DATE_FORMAT(d.expiry_date,'%Y-%m-%d') expiryDate,d.status,d.notes,d.external_url externalUrl,f.uid fileUid,f.original_name originalName,f.mime_type mimeType,f.size_bytes sizeBytes,f.extension,f.storage_path filePath ${documentFrom()}`
}
function mapDocument(row: RowDataPacket) {
  const {
    fileUid,
    originalName,
    mimeType,
    sizeBytes,
    extension,
    filePath,
    externalUrl,
    employeeName,
    site,
    ...document
  } = row
  return {
    ...document,
    employeeName,
    site,
    externalUrl: externalUrl ? googleDriveDocument(externalUrl)?.url : undefined,
    externalPreviewUrl: externalUrl ? googleDriveDocument(externalUrl)?.previewUrl : undefined,
    file: fileUid ? {
      uid: fileUid,
      originalName,
      mimeType,
      sizeBytes: Number(sizeBytes),
      extension,
      url: fileUrl(filePath),
    } : undefined,
  }
}
