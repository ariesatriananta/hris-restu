import { z } from 'zod'
import { Router } from 'express'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import type { Pool, PoolConnection } from 'mysql2/promise'
import { randomUUID } from 'node:crypto'
import { pool } from '../db.js'
import { writeAudit } from '../lib/audit.js'
import { ApiError } from '../lib/errors.js'
import { assertBpjsTransferAllowed, loadBpjsTransferCandidates, moveMutableHomeBpjsSettlement } from '../lib/payroll-bpjs-assistance.js'
import {
  createProcessingRun,
  runDto,
  runProjection,
  schedulePayrollCalculation,
  type PayrollRunRow,
} from '../lib/payroll-simulation.js'
import {
  authenticate,
  requirePermission,
  type AuthContext,
} from '../middleware/authenticate.js'

const uuid = z.string().uuid()
const moneyInput = z
  .string()
  .trim()
  .regex(/^\d{1,16}(?:\.\d{1,2})?$/)
const calculateInput = z.object({ idempotencyKey: uuid }).strict()
const manualInput = z
  .object({
    employeeUid: uuid,
    componentTypeUid: uuid,
    amount: moneyInput,
    notes: z.string().trim().max(500).optional(),
    idempotencyKey: uuid,
  })
  .strict()
const cancelManualInput = z
  .object({
    reason: z.string().trim().min(5).max(500),
    idempotencyKey: uuid,
  })
  .strict()
const correctManualInput = z
  .object({
    amount: moneyInput,
    notes: z.string().trim().max(500).nullable().optional(),
    reason: z.string().trim().min(5).max(500),
    idempotencyKey: uuid,
  })
  .strict()

function isGlobalViewer(auth: AuthContext) {
  return auth.roles.includes('SUPER_ADMIN') || auth.roles.includes('DIRECTOR')
}

function enforceSite(auth: AuthContext, code: string) {
  if (!isGlobalViewer(auth) && !auth.siteAccess.includes(code)) {
    throw new ApiError(403, 'Akses site Payroll ditolak.')
  }
}

function enforceMutationAccess(auth: AuthContext) {
  if (auth.roles.includes('DIRECTOR') && !auth.roles.includes('SUPER_ADMIN')) {
    throw new ApiError(403, 'Direktur memiliki akses baca-saja pada Payroll.')
  }
}

async function period(
  auth: AuthContext,
  uid: string,
  lock = false,
  executor: Pick<Pool | PoolConnection, 'query'> = pool
) {
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT pp.id,pp.uid,pp.site_id siteId,pp.status,
            pp.payroll_basis payrollBasis,pp.pay_frequency payFrequency,
            pp.employee_type_code employeeType,
            DATE_FORMAT(pp.period_start,'%Y-%m-%d') periodStart,
            DATE_FORMAT(pp.period_end,'%Y-%m-%d') periodEnd,s.code siteCode
       FROM payroll_periods pp JOIN sites s ON s.id=pp.site_id
      WHERE pp.uid=? ${lock ? 'FOR UPDATE' : ''}`,
    [uid]
  )
  if (!rows[0]) throw new ApiError(404, 'Periode Payroll tidak ditemukan.')
  enforceSite(auth, String(rows[0].siteCode))
  return rows[0]
}

function amount(value: unknown) {
  const text = String(value ?? '0.00')
  return text.includes('.')
    ? `${text.split('.')[0]}.${(text.split('.')[1] ?? '').padEnd(2, '0').slice(0, 2)}`
    : `${text}.00`
}

function positiveMoney(value: string) {
  const [integer, fraction = ''] = value.split('.')
  if (BigInt(`${integer}${fraction.padEnd(2, '0')}`) <= 0n) {
    throw new ApiError(422, 'Nominal komponen harus lebih besar dari nol.')
  }
  return `${integer}.${fraction.padEnd(2, '0')}`
}

async function assertManualComponentsMutable(
  conn: PoolConnection,
  payrollPeriodId: number
) {
  const [locks] = await conn.query<RowDataPacket[]>(
    `SELECT
       EXISTS(SELECT 1 FROM payroll_runs run
               WHERE run.payroll_period_id=? AND run.status='PROCESSING') processingRun,
       EXISTS(SELECT 1 FROM payroll_approvals approval
               WHERE approval.payroll_period_id=?
                 AND approval.status IN ('PENDING','APPROVED')) lockedApproval`,
    [payrollPeriodId, payrollPeriodId]
  )
  if (Number(locks[0]?.processingRun) === 1) {
    throw new ApiError(
      409,
      'Komponen manual tidak dapat diubah saat perhitungan Payroll berjalan.'
    )
  }
  if (Number(locks[0]?.lockedApproval) === 1) {
    throw new ApiError(
      409,
      'Komponen manual tidak dapat diubah setelah masuk proses persetujuan.'
    )
  }
}

function manualDto(row: RowDataPacket) {
  return {
    uid: row.uid,
    status: row.status,
    employee: {
      uid: row.employeeUid,
      employeeNumber: row.employeeNumber,
      fullName: row.fullName,
    },
    componentType: {
      uid: row.componentTypeUid,
      code: row.componentCode,
      name: row.componentName,
      category: row.componentCategory,
    },
    amount: amount(row.amount),
    notes: row.notes ?? null,
    createdAt: row.createdAt,
    cancelledAt: row.cancelledAt ?? null,
    cancellationReason: row.cancellationReason ?? null,
  }
}

function jsonValue(value: unknown) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

const manualProjection = `SELECT manual.id,manual.uid,manual.payroll_period_id periodId,
  manual.status,manual.amount,manual.notes,manual.idempotency_key idempotencyKey,
  CONCAT(DATE_FORMAT(manual.created_at,'%Y-%m-%dT%H:%i:%s.000'),'Z') createdAt,
  IF(manual.cancelled_at IS NULL,NULL,CONCAT(DATE_FORMAT(manual.cancelled_at,'%Y-%m-%dT%H:%i:%s.000'),'Z')) cancelledAt,
  manual.cancellation_reason cancellationReason,
  e.uid employeeUid,e.employee_number employeeNumber,e.full_name fullName,
  pct.uid componentTypeUid,pct.code componentCode,pct.name componentName,
  pct.component_category componentCategory
 FROM payroll_period_manual_components manual
 JOIN employees e ON e.id=manual.employee_id
 JOIN payroll_component_types pct ON pct.id=manual.payroll_component_type_id`

async function loadRun(auth: AuthContext, uid: string) {
  const [rows] = await pool.query<PayrollRunRow[]>(
    `${runProjection} WHERE pr.uid=?`,
    [uid]
  )
  if (!rows[0]) throw new ApiError(404, 'Run Payroll tidak ditemukan.')
  enforceSite(auth, rows[0].siteCode)
  return rows[0]
}

function requireCompletedRun(run: PayrollRunRow) {
  if (run.status !== 'COMPLETED') {
    throw new ApiError(
      409,
      'Hasil karyawan tersedia setelah simulasi Payroll selesai.'
    )
  }
}

export const payrollSimulationsRouter = Router()
payrollSimulationsRouter.use(authenticate)

payrollSimulationsRouter.get('/periods/:periodUid/bpjs-transfers', requirePermission('payroll.view'), async (req, res, next) => {
  try {
    const current = await period(res.locals.auth, uuid.parse(req.params.periodUid))
    res.json({ data: await loadBpjsTransferCandidates(pool, Number(current.id)) })
  } catch (error) { next(error) }
})

payrollSimulationsRouter.post('/periods/:periodUid/bpjs-transfers/:employeeUid', requirePermission('payroll.calculate'), async (req, res, next) => {
  const conn = await pool.getConnection()
  try {
    const auth = res.locals.auth as AuthContext
    enforceMutationAccess(auth)
    const employeeUid = uuid.parse(req.params.employeeUid)
    z.object({ confirmed: z.literal(true) }).strict().parse(req.body)
    await conn.beginTransaction()
    // Same global policy lock as calculation prevents a home calculation racing a transfer.
    const current = await period(auth, uuid.parse(req.params.periodUid), true, conn)
    await conn.query(`SELECT id FROM payroll_bpjs_policies WHERE status='ACTIVE' ORDER BY id FOR UPDATE`)
    if (!['DRAFT', 'CALCULATED'].includes(String(current.status))) throw new ApiError(409, 'Periode payroll sudah terkunci.')
    const [employees] = await conn.query<RowDataPacket[]>(`SELECT id FROM employees WHERE uid=? FOR UPDATE`, [employeeUid])
    if (!employees[0]) throw new ApiError(404, 'Karyawan tidak ditemukan.')
    const candidates = await loadBpjsTransferCandidates(conn, Number(current.id))
    const candidate = candidates.find((item) => item.employeeUid === employeeUid)
    assertBpjsTransferAllowed(candidate)
    if (!auth.roles.includes('SUPER_ADMIN') && !auth.siteAccess.includes(candidate!.homeSiteCode)) {
      throw new ApiError(403, 'Pengalihan BPJS memerlukan akses site asal dan tujuan.')
    }
    let homeRequiresRecalculation = false
    if (!candidate!.authorized) {
      const homePeriodId = await moveMutableHomeBpjsSettlement(conn, { employeeId: Number(employees[0].id), targetPeriodId: Number(current.id), actorId: auth.id })
      homeRequiresRecalculation = homePeriodId !== null
      await conn.execute(`INSERT INTO payroll_bpjs_transfer_authorizations
        (uid,employee_id,contribution_month,home_site_id,target_site_id,target_payroll_period_id,created_by)
        SELECT UUID(),?,period.bpjs_contribution_month,assistance.home_site_id,period.site_id,period.id,?
        FROM payroll_periods period JOIN employee_site_assistances assistance
          ON assistance.employee_id=? AND assistance.host_site_id=period.site_id AND assistance.status='ACTIVE'
          AND assistance.effective_from<=period.period_end AND (assistance.effective_to IS NULL OR assistance.effective_to>=period.period_start)
        WHERE period.id=? ORDER BY assistance.effective_from DESC LIMIT 1`, [employees[0].id, auth.id, employees[0].id, current.id])
      await writeAudit({ auth, module: 'PAYROLL', siteId: Number(current.siteId), action: 'UPDATE', table: 'payroll_bpjs_transfer_authorizations',
        recordId: Number(employees[0].id), recordUid: employeeUid, description: 'Potongan BPJS dialihkan ke payroll perbantuan; dasar site asal dipertahankan.',
        afterData: { periodUid: req.params.periodUid, contributionMonth: candidate!.contributionMonth, amount: candidate!.amount, homePeriodRequiresRecalculation: homePeriodId } }, conn)
    }
    await conn.commit()
    res.json({ data: { authorized: true, requiresRecalculation: true, homeRequiresRecalculation } })
  } catch (error) {
    await conn.rollback()
    const code = (error as { code?: string }).code
    next(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(code ?? '')
      ? new ApiError(409, 'Payroll sedang berubah. Coba pengalihan BPJS kembali.') : error)
  } finally { conn.release() }
})

payrollSimulationsRouter.get(
  '/periods/:periodUid/simulation-meta',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const current = await period(auth, uuid.parse(req.params.periodUid))
      const [componentTypes] = await pool.query<RowDataPacket[]>(
        `SELECT uid,code,name,component_category category
         FROM payroll_component_types
        WHERE is_active=1 AND calculation_method='MANUAL' ORDER BY component_category,name`
      )
      const [employees] = await pool.query<RowDataPacket[]>(
        `SELECT e.uid,e.employee_number employeeNumber,e.full_name fullName,
                et.code employeeType,et.name employeeTypeName,
                production_section.name productionSection,
                production_module.name productionModule
         FROM employees e
         JOIN operational_employee_employment_histories eh ON eh.id=(
           SELECT latest.id FROM operational_employee_employment_histories latest
            WHERE latest.employee_id=e.id AND latest.site_id=?
              AND latest.effective_from<=? AND (latest.effective_to IS NULL OR latest.effective_to>=?)
            ORDER BY latest.effective_from DESC,latest.id DESC LIMIT 1)
         JOIN employee_types et ON et.id=eh.employee_type_id AND et.code=?
         LEFT JOIN production_module_sections module_section
           ON module_section.id=eh.production_module_section_id
         LEFT JOIN production_sections production_section
           ON production_section.id=module_section.production_section_id
         LEFT JOIN production_modules production_module
           ON production_module.id=module_section.production_module_id
        ORDER BY e.full_name,e.employee_number`,
        [
          current.siteId,
          current.periodEnd,
          current.periodStart,
          current.employeeType,
        ]
      )
      res.json({ data: { componentTypes, employees } })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.get(
  '/periods/:periodUid/manual-components',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const current = await period(auth, uuid.parse(req.params.periodUid))
      const [rows] = await pool.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.payroll_period_id=? ORDER BY manual.created_at DESC,manual.id DESC`,
        [current.id]
      )
      res.json({ data: rows.map(manualDto) })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.get(
  '/periods/:periodUid/manual-components/:componentUid/revisions',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const current = await period(auth, uuid.parse(req.params.periodUid))
      const componentUid = uuid.parse(req.params.componentUid)
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT revision.uid,revision.revision_type revisionType,
                revision.before_data beforeData,revision.after_data afterData,
                revision.reason,
                CONCAT(DATE_FORMAT(revision.revised_at,'%Y-%m-%dT%H:%i:%s.000'),'Z') revisedAt,
                actor.uid revisedByUid,COALESCE(actor.full_name,'Pengguna tidak tersedia') revisedByName
           FROM payroll_period_manual_component_revisions revision
           JOIN payroll_period_manual_components manual
             ON manual.id=revision.payroll_period_manual_component_id
           LEFT JOIN users actor ON actor.id=revision.revised_by
          WHERE manual.uid=? AND manual.payroll_period_id=?
          ORDER BY revision.revised_at DESC,revision.id DESC`,
        [componentUid, current.id]
      )
      res.json({
        data: rows.map((row) => ({
          uid: row.uid,
          revisionType: row.revisionType,
          beforeData: jsonValue(row.beforeData),
          afterData: jsonValue(row.afterData),
          reason: row.reason ?? null,
          revisedAt: row.revisedAt,
          revisedBy: { uid: row.revisedByUid ?? null, name: row.revisedByName },
        })),
      })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.post(
  '/periods/:periodUid/manual-components',
  requirePermission('payroll.calculate'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      enforceMutationAccess(auth)
      const periodUid = uuid.parse(req.params.periodUid)
      const input = manualInput.parse(req.body)
      const normalizedAmount = positiveMoney(input.amount)
      await conn.beginTransaction()
      const current = await period(auth, periodUid, true, conn)
      if (!['DRAFT', 'CALCULATED'].includes(String(current.status)))
        throw new ApiError(
          409,
          'Komponen manual hanya dapat diubah sebelum proses persetujuan.'
        )
      await assertManualComponentsMutable(conn, Number(current.id))
      const [replayRows] = await conn.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.idempotency_key=? FOR UPDATE`,
        [input.idempotencyKey]
      )
      if (replayRows[0]) {
        const replay = replayRows[0]
        if (
          Number(replay.periodId) !== Number(current.id) ||
          replay.employeeUid !== input.employeeUid ||
          replay.componentTypeUid !== input.componentTypeUid ||
          amount(replay.amount) !== normalizedAmount ||
          String(replay.notes ?? '') !== String(input.notes ?? '')
        ) {
          throw new ApiError(
            409,
            'Idempotency key sudah digunakan untuk komponen manual berbeda.'
          )
        }
        await conn.commit()
        return res.json({ data: manualDto(replay) })
      }
      const [employees] = await conn.query<RowDataPacket[]>(
        `SELECT e.id,e.uid FROM employees e
        WHERE e.uid=? AND EXISTS (
          SELECT 1 FROM operational_employee_employment_histories eh
          JOIN employee_types et ON et.id=eh.employee_type_id AND et.code=?
           WHERE eh.employee_id=e.id AND eh.site_id=?
             AND eh.effective_from<=? AND (eh.effective_to IS NULL OR eh.effective_to>=?)
        ) FOR UPDATE`,
        [
          input.employeeUid,
          current.employeeType,
          current.siteId,
          current.periodEnd,
          current.periodStart,
        ]
      )
      if (!employees[0])
        throw new ApiError(
          422,
          'Karyawan tidak eligible pada site dan periode Payroll ini.'
        )
      const [types] = await conn.query<RowDataPacket[]>(
        `SELECT id,uid,code,name,component_category category FROM payroll_component_types
        WHERE uid=? AND is_active=1 AND calculation_method='MANUAL' FOR UPDATE`,
        [input.componentTypeUid]
      )
      if (!types[0])
        throw new ApiError(
          422,
          'Jenis komponen Payroll tidak tersedia untuk input manual.'
        )
      if (types[0].code === 'LOAN') {
        const [home] = await conn.query<RowDataPacket[]>(
          `SELECT id FROM employee_employment_histories WHERE employee_id=? AND site_id=?
           AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) LIMIT 1`,
          [employees[0].id, current.siteId, current.periodEnd, current.periodStart]
        )
        if (!home[0]) throw new ApiError(422, 'Potongan pinjaman hanya dicatat di payroll site asal.')
      }
      const manualUid = randomUUID()
      const [inserted] = await conn.execute<ResultSetHeader>(
        `INSERT INTO payroll_period_manual_components(
         uid,payroll_period_id,employee_id,payroll_component_type_id,amount,notes,
         status,active_slot,idempotency_key,created_by,updated_by
       ) VALUES(?,?,?,?,?,?,'ACTIVE',1,?,?,?)`,
        [
          manualUid,
          current.id,
          employees[0].id,
          types[0].id,
          normalizedAmount,
          input.notes ?? null,
          input.idempotencyKey,
          auth.id,
          auth.id,
        ]
      )
      const afterData = {
        employeeUid: input.employeeUid,
        componentTypeUid: input.componentTypeUid,
        amount: normalizedAmount,
        notes: input.notes ?? null,
        status: 'ACTIVE',
      }
      await conn.execute(
        `INSERT INTO payroll_period_manual_component_revisions(
         uid,payroll_period_manual_component_id,revision_type,idempotency_key,
         before_data,after_data,reason,revised_by
       ) VALUES(?,?,'CREATE',?,?,?,NULL,?)`,
        [
          randomUUID(),
          inserted.insertId,
          input.idempotencyKey,
          JSON.stringify({}),
          JSON.stringify(afterData),
          auth.id,
        ]
      )
      await writeAudit(
        {
          auth,
          request: req,
          module: 'PAYROLL',
          siteId: Number(current.siteId),
          action: 'CREATE',
          table: 'payroll_period_manual_components',
          recordId: inserted.insertId,
          recordUid: manualUid,
          description: 'Menambahkan komponen manual periode Payroll.',
          afterData,
        },
        conn
      )
      const [created] = await conn.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.id=?`,
        [inserted.insertId]
      )
      await conn.commit()
      res.status(201).json({ data: manualDto(created[0]) })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)

payrollSimulationsRouter.post(
  '/periods/:periodUid/manual-components/:componentUid/cancel',
  requirePermission('payroll.calculate'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      enforceMutationAccess(auth)
      const periodUid = uuid.parse(req.params.periodUid)
      const componentUid = uuid.parse(req.params.componentUid)
      const input = cancelManualInput.parse(req.body)
      await conn.beginTransaction()
      const current = await period(auth, periodUid, true, conn)
      if (!['DRAFT', 'CALCULATED'].includes(String(current.status)))
        throw new ApiError(
          409,
          'Komponen manual tidak dapat dibatalkan setelah proses persetujuan dimulai.'
        )
      await assertManualComponentsMutable(conn, Number(current.id))
      const [revisionReplay] = await conn.query<RowDataPacket[]>(
        `SELECT revision.payroll_period_manual_component_id sourceId,manual.uid sourceUid
         FROM payroll_period_manual_component_revisions revision
         JOIN payroll_period_manual_components manual ON manual.id=revision.payroll_period_manual_component_id
        WHERE revision.idempotency_key=? AND revision.revision_type='CANCELLATION' FOR UPDATE`,
        [input.idempotencyKey]
      )
      if (revisionReplay[0]) {
        if (revisionReplay[0].sourceUid !== componentUid)
          throw new ApiError(
            409,
            'Idempotency key sudah digunakan untuk pembatalan berbeda.'
          )
        const [replayed] = await conn.query<RowDataPacket[]>(
          `${manualProjection} WHERE manual.id=?`,
          [revisionReplay[0].sourceId]
        )
        await conn.commit()
        return res.json({ data: manualDto(replayed[0]) })
      }
      const [rows] = await conn.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.uid=? AND manual.payroll_period_id=? FOR UPDATE`,
        [componentUid, current.id]
      )
      const manual = rows[0]
      if (!manual) throw new ApiError(404, 'Komponen manual tidak ditemukan.')
      if (manual.status !== 'ACTIVE')
        throw new ApiError(409, 'Komponen manual sudah tidak aktif.')
      const beforeData = manualDto(manual)
      await conn.execute(
        `UPDATE payroll_period_manual_components SET status='CANCELLED',active_slot=NULL,
              cancelled_at=NOW(3),cancelled_by=?,cancellation_reason=?,updated_by=? WHERE id=?`,
        [auth.id, input.reason, auth.id, manual.id]
      )
      await conn.execute(
        `INSERT INTO payroll_period_manual_component_revisions(
         uid,payroll_period_manual_component_id,revision_type,idempotency_key,
         before_data,after_data,reason,revised_by
       ) VALUES(?,?,'CANCELLATION',?,?,?,?,?)`,
        [
          randomUUID(),
          manual.id,
          input.idempotencyKey,
          JSON.stringify(beforeData),
          JSON.stringify({
            ...beforeData,
            status: 'CANCELLED',
            cancellationReason: input.reason,
          }),
          input.reason,
          auth.id,
        ]
      )
      await writeAudit(
        {
          auth,
          request: req,
          module: 'PAYROLL',
          siteId: Number(current.siteId),
          action: 'UPDATE',
          table: 'payroll_period_manual_components',
          recordId: Number(manual.id),
          recordUid: manual.uid,
          description: 'Membatalkan komponen manual periode Payroll.',
          reason: input.reason,
          beforeData,
          afterData: { status: 'CANCELLED', cancellationReason: input.reason },
        },
        conn
      )
      const [cancelled] = await conn.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.id=?`,
        [manual.id]
      )
      await conn.commit()
      res.json({ data: manualDto(cancelled[0]) })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)

payrollSimulationsRouter.patch(
  '/periods/:periodUid/manual-components/:componentUid',
  requirePermission('payroll.calculate'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      enforceMutationAccess(auth)
      const periodUid = uuid.parse(req.params.periodUid)
      const componentUid = uuid.parse(req.params.componentUid)
      const input = correctManualInput.parse(req.body)
      const normalizedAmount = positiveMoney(input.amount)
      await conn.beginTransaction()
      const current = await period(auth, periodUid, true, conn)
      if (!['DRAFT', 'CALCULATED'].includes(String(current.status)))
        throw new ApiError(
          409,
          'Komponen manual tidak dapat dikoreksi setelah proses persetujuan dimulai.'
        )
      await assertManualComponentsMutable(conn, Number(current.id))
      const [revisionReplay] = await conn.query<RowDataPacket[]>(
        `SELECT revision.payroll_period_manual_component_id sourceId,manual.uid sourceUid
         FROM payroll_period_manual_component_revisions revision
         JOIN payroll_period_manual_components manual ON manual.id=revision.payroll_period_manual_component_id
        WHERE revision.idempotency_key=? AND revision.revision_type='CORRECTION' FOR UPDATE`,
        [input.idempotencyKey]
      )
      if (revisionReplay[0]) {
        if (revisionReplay[0].sourceUid !== componentUid)
          throw new ApiError(
            409,
            'Idempotency key sudah digunakan untuk koreksi berbeda.'
          )
        const [replayed] = await conn.query<RowDataPacket[]>(
          `${manualProjection} WHERE manual.id=?`,
          [revisionReplay[0].sourceId]
        )
        await conn.commit()
        return res.json({ data: manualDto(replayed[0]) })
      }
      const [rows] = await conn.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.uid=? AND manual.payroll_period_id=? FOR UPDATE`,
        [componentUid, current.id]
      )
      const manual = rows[0]
      if (!manual) throw new ApiError(404, 'Komponen manual tidak ditemukan.')
      if (manual.status !== 'ACTIVE')
        throw new ApiError(
          409,
          'Hanya komponen manual aktif yang dapat dikoreksi.'
        )
      const beforeData = manualDto(manual)
      const notes = input.notes === undefined ? manual.notes : input.notes
      await conn.execute(
        `UPDATE payroll_period_manual_components SET amount=?,notes=?,updated_by=? WHERE id=?`,
        [normalizedAmount, notes ?? null, auth.id, manual.id]
      )
      const afterData = {
        ...beforeData,
        amount: normalizedAmount,
        notes: notes ?? null,
      }
      await conn.execute(
        `INSERT INTO payroll_period_manual_component_revisions(
         uid,payroll_period_manual_component_id,revision_type,idempotency_key,
         before_data,after_data,reason,revised_by
       ) VALUES(?,?,'CORRECTION',?,?,?,?,?)`,
        [
          randomUUID(),
          manual.id,
          input.idempotencyKey,
          JSON.stringify(beforeData),
          JSON.stringify(afterData),
          input.reason,
          auth.id,
        ]
      )
      await writeAudit(
        {
          auth,
          request: req,
          module: 'PAYROLL',
          siteId: Number(current.siteId),
          action: 'UPDATE',
          table: 'payroll_period_manual_components',
          recordId: Number(manual.id),
          recordUid: manual.uid,
          description: 'Mengoreksi komponen manual periode Payroll.',
          reason: input.reason,
          beforeData,
          afterData,
        },
        conn
      )
      const [updated] = await conn.query<RowDataPacket[]>(
        `${manualProjection} WHERE manual.id=?`,
        [manual.id]
      )
      await conn.commit()
      res.json({ data: manualDto(updated[0]) })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)

payrollSimulationsRouter.post(
  '/periods/:periodUid/calculate',
  requirePermission('payroll.calculate'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      enforceMutationAccess(auth)
      const periodUid = uuid.parse(req.params.periodUid)
      const input = calculateInput.parse(req.body)
      const result = await createProcessingRun({
        auth,
        periodUid,
        idempotencyKey: input.idempotencyKey,
        request: req,
      })
      if (!result.replay && result.row.status === 'PROCESSING')
        schedulePayrollCalculation(Number(result.row.id), auth)
      res
        .status(result.replay && result.row.status !== 'PROCESSING' ? 200 : 202)
        .json({ data: runDto(result.row) })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.get(
  '/periods/:periodUid/runs',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const current = await period(auth, uuid.parse(req.params.periodUid))
      const [rows] = await pool.query<PayrollRunRow[]>(
        `${runProjection} WHERE pr.payroll_period_id=? ORDER BY pr.run_number DESC,pr.id DESC`,
        [current.id]
      )
      res.json({ data: rows.map(runDto) })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.get(
  '/runs/:runUid',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const run = await loadRun(auth, uuid.parse(req.params.runUid))
      const [issues] = await pool.query<RowDataPacket[]>(
        `SELECT COALESCE(SUM(net_pay<0),0) negativeNetEmployees,
              COALESCE(SUM(bank_account_number_snapshot IS NULL OR TRIM(bank_account_number_snapshot)=''),0) missingBankEmployees
         FROM payroll_employee_results WHERE payroll_run_id=?`,
        [run.id]
      )
      res.json({
        data: {
          ...runDto(run),
          issues: {
            negativeNetEmployees: Number(issues[0]?.negativeNetEmployees ?? 0),
            missingBankEmployees: Number(issues[0]?.missingBankEmployees ?? 0),
          },
        },
      })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.post(
  '/runs/:runUid/recover-stale',
  requirePermission('payroll.calculate'),
  async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const auth = res.locals.auth as AuthContext
      enforceMutationAccess(auth)
      const runUid = uuid.parse(req.params.runUid)
      await conn.beginTransaction()
      const [rows] = await conn.query<PayrollRunRow[]>(
        `${runProjection} WHERE pr.uid=? FOR UPDATE`,
        [runUid]
      )
      const run = rows[0]
      if (!run) throw new ApiError(404, 'Run Payroll tidak ditemukan.')
      enforceSite(auth, run.siteCode)
      const [stale] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM payroll_runs WHERE id=? AND status='PROCESSING' AND calculation_started_at<DATE_SUB(NOW(3),INTERVAL 30 MINUTE) FOR UPDATE`,
        [run.id]
      )
      if (!stale[0])
        throw new ApiError(
          409,
          'Run Payroll belum dapat dipulihkan karena tidak stale atau sudah selesai.'
        )
      await conn.execute(
        `UPDATE payroll_runs SET status='FAILED',processing_slot=NULL,calculation_finished_at=NOW(3),error_message='Run PROCESSING dipulihkan setelah melewati batas 30 menit.',updated_by=? WHERE id=?`,
        [auth.id, run.id]
      )
      await writeAudit(
        {
          auth,
          request: req,
          module: 'PAYROLL',
          siteId: Number(run.siteId),
          action: 'OTHER',
          table: 'payroll_runs',
          recordId: Number(run.id),
          recordUid: run.uid,
          description: 'Memulihkan run Payroll stale menjadi FAILED.',
          reason: 'PROCESSING melebihi 30 menit.',
          beforeData: { status: 'PROCESSING' },
          afterData: { status: 'FAILED' },
        },
        conn
      )
      const [updated] = await conn.query<PayrollRunRow[]>(
        `${runProjection} WHERE pr.id=?`,
        [run.id]
      )
      await conn.commit()
      res.json({ data: runDto(updated[0]) })
    } catch (error) {
      await conn.rollback()
      next(error)
    } finally {
      conn.release()
    }
  }
)

payrollSimulationsRouter.get(
  '/runs/:runUid/employees',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const run = await loadRun(auth, uuid.parse(req.params.runUid))
      requireCompletedRun(run)
      const page = Math.max(1, Number(req.query.page ?? 1) || 1)
      const pageSize = Math.min(
        500,
        Math.max(1, Number(req.query.pageSize ?? 50) || 50)
      )
      const query = String(req.query.query ?? '').trim()
      const issue = z
        .enum(['NEGATIVE_NET', 'MISSING_BANK'])
        .optional()
        .parse(req.query.issue || undefined)
      const sectionUid = req.query.sectionUid
        ? uuid.parse(String(req.query.sectionUid))
        : undefined
      const moduleUid = req.query.moduleUid
        ? uuid.parse(String(req.query.moduleUid))
        : undefined
      const where = ['result.payroll_run_id=?']
      const placementJoin = `LEFT JOIN operational_employee_employment_histories placement ON placement.id=(
          SELECT latest.id FROM operational_employee_employment_histories latest
           WHERE latest.employee_id=result.employee_id AND latest.site_id=result.site_id
             AND latest.effective_from<=? AND (latest.effective_to IS NULL OR latest.effective_to>=?)
           ORDER BY latest.effective_from DESC,latest.id DESC LIMIT 1)
        LEFT JOIN production_module_sections module_section ON module_section.id=placement.production_module_section_id
        LEFT JOIN production_modules production_module ON production_module.id=module_section.production_module_id
        LEFT JOIN production_sections production_section ON production_section.id=module_section.production_section_id`
      const values: unknown[] = [run.periodEnd, run.periodStart, run.id]
      if (query) {
        where.push(
          '(result.employee_number_snapshot LIKE ? OR result.employee_name_snapshot LIKE ?)'
        )
        values.push(`%${query}%`, `%${query}%`)
      }
      if (issue === 'NEGATIVE_NET') where.push('result.net_pay<0')
      if (issue === 'MISSING_BANK')
        where.push(
          "(result.bank_account_number_snapshot IS NULL OR TRIM(result.bank_account_number_snapshot)='')"
        )
      if (sectionUid) {
        where.push('production_section.uid=?')
        values.push(sectionUid)
      }
      if (moduleUid) {
        where.push('production_module.uid=?')
        values.push(moduleUid)
      }
      const [counts] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) total FROM payroll_employee_results result ${placementJoin} WHERE ${where.join(' AND ')}`,
        values
      )
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT result.uid,result.employee_number_snapshot employeeNumber,result.employee_name_snapshot fullName,
              result.employee_type_snapshot employeeType,result.department_name_snapshot departmentName,
              result.position_name_snapshot positionName,result.production_transaction_count productionTransactionCount,
              production_section.uid productionSectionUid,production_section.name productionSection,
              production_module.uid productionModuleUid,production_module.name productionModule,
              result.attendance_days attendanceDays,
              (SELECT COALESCE(SUM(time_detail.is_payable=1),0)
                 FROM payroll_time_details time_detail
                WHERE time_detail.payroll_employee_result_id=result.id) payablePresentDays,
              (SELECT COALESCE(SUM(time_detail.warning_code='OFFDAY_PRESENT'),0)
                 FROM payroll_time_details time_detail
                WHERE time_detail.payroll_employee_result_id=result.id) offdayPresentDays,
              result.piece_rate_amount pieceRateAmount,result.basic_salary_amount basicSalaryAmount,
              result.additional_earnings additionalEarnings,
              result.gross_earnings grossEarnings,result.total_deductions totalDeductions,result.net_pay netPay,
              result.bank_name_snapshot bankName,result.bank_account_number_snapshot bankAccountNumber,
              monthly.full_basic_salary_snapshot fullBasicSalary,
              monthly.eligible_calendar_days eligibleCalendarDays,
              monthly.period_calendar_days periodCalendarDays,
              monthly.prorated_basic_salary proratedBasicSalary,
              monthly.scheduled_work_days scheduledWorkDays,
              monthly.alpha_days alphaDays,monthly.permission_days permissionDays,
              monthly.alpha_deduction alphaDeduction,
              monthly.permission_deduction permissionDeduction
         FROM payroll_employee_results result
         ${placementJoin}
         LEFT JOIN payroll_monthly_summaries monthly
           ON monthly.payroll_employee_result_id=result.id
        WHERE ${where.join(' AND ')}
        ORDER BY result.employee_name_snapshot,result.employee_number_snapshot LIMIT ? OFFSET ?`,
        [...values, pageSize, (page - 1) * pageSize]
      )
      const [placementRows] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT production_section.uid productionSectionUid,production_section.name productionSection,
                production_module.uid productionModuleUid,production_module.name productionModule
           FROM payroll_employee_results result ${placementJoin}
          WHERE result.payroll_run_id=?
          ORDER BY production_section.name,production_module.name`,
        [run.periodEnd, run.periodStart, run.id]
      )
      const data = rows.map((row) => ({
        uid: row.uid,
        employeeNumber: row.employeeNumber,
        fullName: row.fullName,
        employeeType: row.employeeType,
        departmentName: row.departmentName,
        positionName: row.positionName,
        productionSectionUid: row.productionSectionUid ?? null,
        productionSection: row.productionSection ?? null,
        productionModuleUid: row.productionModuleUid ?? null,
        productionModule: row.productionModule ?? null,
        productionTransactionCount: Number(row.productionTransactionCount),
        attendanceDays: Number(row.attendanceDays),
        payablePresentDays: Number(row.payablePresentDays ?? 0),
        offdayPresentDays: Number(row.offdayPresentDays ?? 0),
        pieceRateAmount: amount(row.pieceRateAmount),
        basicSalaryAmount: amount(row.basicSalaryAmount),
        additionalEarnings: amount(row.additionalEarnings),
        grossEarnings: amount(row.grossEarnings),
        totalDeductions: amount(row.totalDeductions),
        netPay: amount(row.netPay),
        monthly:
          row.fullBasicSalary == null
            ? null
            : {
                fullBasicSalary: amount(row.fullBasicSalary),
                eligibleCalendarDays: Number(row.eligibleCalendarDays),
                periodCalendarDays: Number(row.periodCalendarDays),
                proratedBasicSalary: amount(row.proratedBasicSalary),
                scheduledWorkDays: Number(row.scheduledWorkDays),
                alphaDays: Number(row.alphaDays),
                permissionDays: Number(row.permissionDays),
                alphaDeduction: amount(row.alphaDeduction),
                permissionDeduction: amount(row.permissionDeduction),
              },
        issues: [
          ...(String(row.netPay).trim().startsWith('-')
            ? ['NEGATIVE_NET']
            : []),
          ...(!row.bankAccountNumber ? ['MISSING_BANK'] : []),
        ],
        bank: {
          bankName: row.bankName ?? null,
          accountLast4: row.bankAccountNumber
            ? String(row.bankAccountNumber).slice(-4)
            : null,
          complete: Boolean(row.bankName && row.bankAccountNumber),
        },
      }))
      const total = Number(counts[0]?.total ?? 0)
      res.json({
        data,
        meta: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
          productionSections: Array.from(
            new Map(
              placementRows
                .filter((item) => item.productionSectionUid)
                .map((item) => [
                  String(item.productionSectionUid),
                  {
                    uid: String(item.productionSectionUid),
                    name: String(item.productionSection),
                  },
                ])
            ).values()
          ),
          productionModules: Array.from(
            new Map(
              placementRows
                .filter((item) => item.productionModuleUid)
                .map((item) => [
                  String(item.productionModuleUid),
                  {
                    uid: String(item.productionModuleUid),
                    name: String(item.productionModule),
                  },
                ])
            ).values()
          ),
        },
      })
    } catch (error) {
      next(error)
    }
  }
)

payrollSimulationsRouter.get(
  '/runs/:runUid/employees/:employeeResultUid',
  requirePermission('payroll.view'),
  async (req, res, next) => {
    try {
      const auth = res.locals.auth as AuthContext
      const run = await loadRun(auth, uuid.parse(req.params.runUid))
      requireCompletedRun(run)
      const resultUid = uuid.parse(req.params.employeeResultUid)
      const [results] = await pool.query<RowDataPacket[]>(
        `SELECT result.*,e.uid employeeUid FROM payroll_employee_results result JOIN employees e ON e.id=result.employee_id
        WHERE result.uid=? AND result.payroll_run_id=?`,
        [resultUid, run.id]
      )
      const result = results[0]
      if (!result)
        throw new ApiError(404, 'Hasil Payroll karyawan tidak ditemukan.')
      const [production] = await pool.query<RowDataPacket[]>(
        `SELECT id,transaction_number_snapshot transactionNumber,DATE_FORMAT(business_date,'%Y-%m-%d') businessDate,
                job_name_snapshot jobName,unit_name_snapshot unitName,
                quantity_snapshot quantity,
                quantity_deduction_percentage_snapshot quantityDeductionPercentage,
                deducted_quantity_snapshot deductedQuantity,
                payable_quantity_snapshot payableQuantity,
                rate_snapshot rate,amount_snapshot amount
           FROM payroll_production_details WHERE payroll_employee_result_id=?
          ORDER BY business_date,transaction_number_snapshot`,
        [result.id]
      )
      const productionIds = production.map((row) => Number(row.id))
      const [productionRates] = productionIds.length
        ? await pool.query<RowDataPacket[]>(
            `SELECT payroll_production_detail_id detailId,
                    min_quantity_snapshot minQuantity,
                    quantity_snapshot quantity,rate_snapshot rate,
                    amount_snapshot amount
               FROM payroll_production_rate_details
              WHERE payroll_production_detail_id IN (${productionIds.map(() => '?').join(',')})
              ORDER BY payroll_production_detail_id,min_quantity_snapshot`,
            productionIds
          )
        : [[] as RowDataPacket[]]
      const [timeDetails] = await pool.query<RowDataPacket[]>(
        `SELECT DATE_FORMAT(detail.business_date,'%Y-%m-%d') businessDate,
                detail.attendance_status_snapshot attendanceStatus,
                detail.calendar_day_type_snapshot calendarDayType,
                detail.is_scheduled isScheduled,detail.is_payable isPayable,
                detail.daily_rate_snapshot dailyRate,detail.amount_snapshot amount,
                detail.worked_minutes_snapshot workedMinutes,detail.warning_code warningCode
           FROM payroll_time_details detail
          WHERE detail.payroll_employee_result_id=?
          ORDER BY detail.business_date,detail.id`,
        [result.id]
      )
      const [trainingProduction] = await pool.query<RowDataPacket[]>(
        `SELECT detail.transaction_number_snapshot transactionNumber,
                DATE_FORMAT(detail.business_date,'%Y-%m-%d') businessDate,
                detail.job_name_snapshot jobName,detail.unit_name_snapshot unitName,
                detail.quantity_snapshot quantity
           FROM payroll_training_production_details detail
          WHERE detail.payroll_employee_result_id=?
          ORDER BY detail.business_date,detail.transaction_number_snapshot`,
        [result.id]
      )
      const [monthlyRows] = await pool.query<RowDataPacket[]>(
        `SELECT summary.full_basic_salary_snapshot fullBasicSalary,
                summary.currency_snapshot currency,
                summary.eligible_calendar_days eligibleCalendarDays,
                summary.period_calendar_days periodCalendarDays,
                summary.prorated_basic_salary proratedBasicSalary,
                summary.scheduled_work_days scheduledWorkDays,
                summary.alpha_days alphaDays,summary.permission_days permissionDays,
                summary.alpha_deduction alphaDeduction,
                summary.permission_deduction permissionDeduction,
                salary.uid salaryHistoryUid
           FROM payroll_monthly_summaries summary
           JOIN employee_salary_histories salary
             ON salary.id=summary.employee_salary_history_id
          WHERE summary.payroll_employee_result_id=?`,
        [result.id]
      )
      const [monthlyDailyRows] = await pool.query<RowDataPacket[]>(
        `SELECT DATE_FORMAT(detail.business_date,'%Y-%m-%d') businessDate,
                detail.attendance_status_snapshot attendanceStatus,
                detail.calendar_day_type_snapshot calendarDayType,
                detail.calendar_reason_type_snapshot calendarReasonType,
                detail.is_scheduled isScheduled,
                detail.deduction_type deductionType,
                detail.full_basic_salary_snapshot fullBasicSalary,
                detail.currency_snapshot currency,
                detail.worked_minutes_snapshot workedMinutes
           FROM payroll_monthly_daily_details detail
          WHERE detail.payroll_employee_result_id=?
          ORDER BY detail.business_date,detail.id`,
        [result.id]
      )
      const [components] = await pool.query<RowDataPacket[]>(
        `SELECT component_code_snapshot code,component_name_snapshot name,component_category category,source_type sourceType,amount,notes FROM payroll_employee_component_details WHERE payroll_employee_result_id=? ORDER BY component_category,component_name_snapshot,id`,
        [result.id]
      )
      const [bpjsRows] = await pool.query<RowDataPacket[]>(
        `SELECT DATE_FORMAT(contribution_month,'%Y-%m') contributionMonth,
                minimum_wage_snapshot minimumWage,
                rounding_unit_snapshot roundingUnit,
                health_employee_amount healthEmployee,
                health_employer_amount healthEmployer,
                jht_employee_amount jhtEmployee,
                jht_employer_amount jhtEmployer,
                jkk_employer_amount jkkEmployer,
                jkm_employer_amount jkmEmployer,
                jp_employee_amount jpEmployee,
                jp_employer_amount jpEmployer,
                total_employee_deduction totalEmployeeDeduction,
                total_employer_contribution totalEmployerContribution
           FROM payroll_employee_bpjs_details
          WHERE payroll_employee_result_id=?`,
        [result.id]
      )
      const [attendance] = await pool.query<RowDataPacket[]>(
        `SELECT scheduled_days scheduledDays,present_days presentDays,absent_days absentDays,leave_days leaveDays,sick_days sickDays,permission_days permissionDays,holiday_days holidayDays,late_minutes lateMinutes,early_leave_minutes earlyLeaveMinutes,worked_minutes workedMinutes FROM payroll_attendance_summaries WHERE payroll_employee_result_id=?`,
        [result.id]
      )
      const showLast4 =
        auth.roles.includes('SUPER_ADMIN') ||
        auth.permissions.includes('payroll.calculate')
      res.json({
        data: {
          uid: result.uid,
          employee: {
            uid: result.employeeUid,
            employeeNumber: result.employee_number_snapshot,
            fullName: result.employee_name_snapshot,
            employeeType: result.employee_type_snapshot,
            departmentName: result.department_name_snapshot,
            positionName: result.position_name_snapshot,
            workGroupName: result.work_group_name_snapshot,
          },
          totals: {
            pieceRateAmount: amount(result.piece_rate_amount),
            basicSalaryAmount: amount(result.basic_salary_amount),
            additionalEarnings: amount(result.additional_earnings),
            grossEarnings: amount(result.gross_earnings),
            totalDeductions: amount(result.total_deductions),
            netPay: amount(result.net_pay),
          },
          bank: {
            bankName: result.bank_name_snapshot ?? null,
            accountNumber: showLast4
              ? (result.bank_account_number_snapshot ?? null)
              : null,
            accountLast4: result.bank_account_number_snapshot
              ? String(result.bank_account_number_snapshot).slice(-4)
              : null,
            accountName: showLast4
              ? (result.bank_account_name_snapshot ?? null)
              : null,
            complete: Boolean(
              result.bank_name_snapshot &&
              result.bank_account_number_snapshot &&
              result.bank_account_name_snapshot
            ),
          },
          production: production.map((row) => ({
            transactionNumber: row.transactionNumber,
            businessDate: row.businessDate,
            jobName: row.jobName,
            unitName: row.unitName,
            quantity: String(row.quantity),
            deductionPercentage: String(row.quantityDeductionPercentage),
            deductionQuantity: String(row.deductedQuantity),
            payableQuantity: String(row.payableQuantity),
            rate: String(row.rate),
            amount: amount(row.amount),
            rateDetails: productionRates
              .filter((tier) => Number(tier.detailId) === Number(row.id))
              .map((tier) => ({
                minQuantity: String(tier.minQuantity),
                quantity: String(tier.quantity),
                rate: String(tier.rate),
                amount: amount(tier.amount),
              })),
          })),
          timeDetails: timeDetails.map((row) => ({
            businessDate: row.businessDate,
            attendanceStatus: row.attendanceStatus,
            calendarDayType: row.calendarDayType,
            isScheduled: Number(row.isScheduled) === 1,
            isPayable: Number(row.isPayable) === 1,
            dailyRate: amount(row.dailyRate),
            amount: amount(row.amount),
            workedMinutes:
              row.workedMinutes == null ? null : Number(row.workedMinutes),
            warningCode: row.warningCode ?? null,
          })),
          trainingProduction: trainingProduction.map((row) => ({
            transactionNumber: row.transactionNumber,
            businessDate: row.businessDate,
            jobName: row.jobName,
            unitName: row.unitName,
            quantity: String(row.quantity),
          })),
          monthlyDetail: monthlyRows[0]
            ? {
                fullBasicSalary: amount(monthlyRows[0].fullBasicSalary),
                currency: monthlyRows[0].currency,
                eligibleCalendarDays: Number(
                  monthlyRows[0].eligibleCalendarDays
                ),
                periodCalendarDays: Number(monthlyRows[0].periodCalendarDays),
                proratedBasicSalary: amount(
                  monthlyRows[0].proratedBasicSalary
                ),
                scheduledWorkDays: Number(monthlyRows[0].scheduledWorkDays),
                alphaDays: Number(monthlyRows[0].alphaDays),
                permissionDays: Number(monthlyRows[0].permissionDays),
                alphaDeduction: amount(monthlyRows[0].alphaDeduction),
                permissionDeduction: amount(
                  monthlyRows[0].permissionDeduction
                ),
                salaryHistoryUid: monthlyRows[0].salaryHistoryUid,
              }
            : null,
          monthlyDailyDetails: monthlyDailyRows.map((row) => ({
            businessDate: row.businessDate,
            attendanceStatus: row.attendanceStatus,
            calendarDayType: row.calendarDayType,
            calendarReasonType: row.calendarReasonType,
            isScheduled: Number(row.isScheduled) === 1,
            deductionType: row.deductionType,
            fullBasicSalary: amount(row.fullBasicSalary),
            currency: row.currency,
            workedMinutes:
              row.workedMinutes == null ? null : Number(row.workedMinutes),
          })),
          components: components.map((row) => ({
            ...row,
            amount: amount(row.amount),
          })),
          bpjs: bpjsRows[0]
            ? {
                contributionMonth: bpjsRows[0].contributionMonth,
                minimumWage: amount(bpjsRows[0].minimumWage),
                roundingUnit: Number(bpjsRows[0].roundingUnit),
                employee: {
                  health: amount(bpjsRows[0].healthEmployee),
                  jht: amount(bpjsRows[0].jhtEmployee),
                  jp: amount(bpjsRows[0].jpEmployee),
                  total: amount(bpjsRows[0].totalEmployeeDeduction),
                },
                employer: {
                  health: amount(bpjsRows[0].healthEmployer),
                  jht: amount(bpjsRows[0].jhtEmployer),
                  jkk: amount(bpjsRows[0].jkkEmployer),
                  jkm: amount(bpjsRows[0].jkmEmployer),
                  jp: amount(bpjsRows[0].jpEmployer),
                  total: amount(bpjsRows[0].totalEmployerContribution),
                },
              }
            : null,
          attendance: attendance[0] ?? null,
          formulaTrace: {
            pieceRate:
              run.payrollBasis === 'PIECE_RATE'
                ? 'SUM(snapshot Produksi POSTED)'
                : null,
            timeBased:
              run.payrollBasis === 'TIME_BASED' &&
              run.payFrequency === 'WEEKLY'
                ? 'ROUND(HALF_UP, SUM(tarif harian pada Attendance PRESENT), Rp1)'
                : null,
            monthly:
              run.payrollBasis === 'TIME_BASED' &&
              run.payFrequency === 'MONTHLY'
                ? 'Prorata = ROUND(gaji pokok x hari kalender eligible / hari kalender periode, Rp1); potongan Alpha dan Izin dibulatkan terpisah dari gaji pokok / hari kerja terjadwal.'
                : null,
            recurring:
              run.payrollBasis === 'PIECE_RATE'
                ? 'Nominal penuh satu kali bila efektif overlap periode'
                : 'Tidak digunakan pada TIME_BASED M5B/M5C',
            manual: 'Komponen ACTIVE pada periode',
            net: 'grossEarnings - totalDeductions',
          },
        },
      })
    } catch (error) {
      next(error)
    }
  }
)
