import { assertNoSiteAssistance } from './employee-site-assistance.js'
import { randomUUID } from 'node:crypto'
import type { Request } from 'express'
import type { RowDataPacket } from 'mysql2'
import type { PoolConnection } from 'mysql2/promise'
import { z } from 'zod'
import { pool } from '../db.js'
import type { AuthContext } from '../middleware/authenticate.js'
import { writeAudit } from './audit.js'
import { businessDate, closeExpiredContractEmployeeStatusOnConnection, transitionContractOnConnection } from './contract-lifecycle.js'
import { assertScheduledStatusWithinContract } from './contract-lifecycle-policy.js'
import { ApiError } from './errors.js'

export const batchContractStatusChangeInput = z.object({
  items: z.array(z.object({
    contractUid: z.string().uuid(),
    action: z.enum(['RESIGN', 'TERMINATE']),
    effectiveDate: z.string().date(),
    reason: z.string().trim().min(1, 'Alasan wajib diisi.').max(500),
  }).strict()).min(1).max(50),
}).strict().refine(({ items }) => new Set(items.map((item) => item.contractUid)).size === items.length,
  'Kontrak tidak boleh dipilih lebih dari sekali.')

type StatusChange = z.infer<typeof batchContractStatusChangeInput>['items'][number]

function enforceSite(auth: AuthContext, site: string) {
  if (!auth.roles.includes('SUPER_ADMIN') && !auth.siteAccess.includes(site))
    throw new ApiError(403, 'Akses site ditolak.')
}

// Shared by individual scheduling and bulk scheduling, inside the caller's transaction.
export async function scheduleContractStatusChangeOnConnection(
  conn: PoolConnection, item: StatusChange, auth: AuthContext, request?: Request
) {
  if (item.effectiveDate <= businessDate())
    throw new ApiError(422, 'Status kerja terjadwal harus memakai tanggal setelah hari ini.')
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT c.id,c.uid,c.employee_id,c.start_date,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate,c.status,
       es.code employeeStatus,e.current_site_id siteId,s.code site
     FROM employee_contracts c JOIN employees e ON e.id=c.employee_id
     JOIN employee_statuses es ON es.id=e.employee_status_id JOIN sites s ON s.id=e.current_site_id
     WHERE c.uid=? FOR UPDATE`, [item.contractUid])
  const contract = rows[0]
  if (!contract) throw new ApiError(404, 'Kontrak tidak ditemukan.')
  await assertNoSiteAssistance(conn, Number(contract.employee_id), item.effectiveDate)
  enforceSite(auth, contract.site)
  if (contract.status !== 'ACTIVE' || contract.employeeStatus !== 'ACTIVE')
    throw new ApiError(422, 'Jadwal hanya dapat dibuat dari kontrak Aktif milik karyawan Aktif.')
  assertScheduledStatusWithinContract(item.effectiveDate, contract.endDate)
  const [newer] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM employee_contracts WHERE employee_id=? AND status<>'CANCELLED'
      AND (start_date>? OR (start_date=? AND id>?)) LIMIT 1 FOR UPDATE`,
    [contract.employee_id, contract.start_date, contract.start_date, contract.id])
  if (newer[0]) throw new ApiError(409, 'Jadwal hanya dapat dibuat dari kontrak terakhir karyawan.')
  const [statusSchedules] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM scheduled_employee_status_changes WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE", [contract.employee_id])
  if (statusSchedules[0]) throw new ApiError(409, 'Karyawan sudah memiliki status kerja terjadwal yang belum diselesaikan.')
  const [mutations] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM scheduled_employee_mutations WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE", [contract.employee_id])
  if (mutations[0]) throw new ApiError(409, 'Karyawan masih memiliki mutasi terjadwal yang belum diselesaikan.')
  const uid = randomUUID()
  await conn.execute(
    `INSERT INTO scheduled_employee_status_changes(uid,employee_id,contract_id,action,effective_date,reason,status,created_by,updated_by)
      VALUES(?,?,?,?,?,?,'SCHEDULED',?,?)`,
    [uid, contract.employee_id, contract.id, item.action, item.effectiveDate, item.reason, auth.id, auth.id])
  await writeAudit({ auth, request, siteId: contract.siteId, action: 'CREATE', table: 'scheduled_employee_status_changes',
    recordUid: uid, description: `Menjadwalkan ${item.action} pada ${item.effectiveDate}.` }, conn)
  return uid
}

async function processItem(conn: PoolConnection, item: StatusChange, auth: AuthContext) {
  const today = businessDate()
  if (item.effectiveDate < today) throw new ApiError(422, 'Tanggal batch minimal hari ini. Gunakan proses individual untuk koreksi historis.')
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT c.id,c.start_date,c.employee_id,c.status,es.code employeeStatus,s.code site FROM employee_contracts c
      JOIN employees e ON e.id=c.employee_id JOIN employee_statuses es ON es.id=e.employee_status_id
      JOIN sites s ON s.id=e.current_site_id WHERE c.uid=? FOR UPDATE`, [item.contractUid])
  const contract = rows[0]
  if (!contract) throw new ApiError(404, 'Kontrak tidak ditemukan.')
  await assertNoSiteAssistance(conn, Number(contract.employee_id), item.effectiveDate)
  enforceSite(auth, contract.site)
  if (contract.employeeStatus !== 'ACTIVE') throw new ApiError(409, 'Status karyawan sudah tidak Aktif.')
  const [newer] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM employee_contracts WHERE employee_id=? AND status<>'CANCELLED'
      AND (start_date>? OR (start_date=? AND id>?)) LIMIT 1 FOR UPDATE`,
    [contract.employee_id, contract.start_date, contract.start_date, contract.id])
  if (newer[0]) throw new ApiError(409, 'Pilih kontrak terakhir karyawan. Selesaikan kontrak lanjutan sebelum resign/PHK.')
  // Pending placement changes must be resolved before ending employment.
  const [mutations] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM scheduled_employee_mutations WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE", [contract.employee_id])
  if (mutations[0]) throw new ApiError(409, 'Karyawan masih memiliki mutasi terjadwal yang belum diselesaikan.')
  if (item.effectiveDate > today) {
    const scheduledUid = await scheduleContractStatusChangeOnConnection(conn, item, auth)
    return { contractUid: item.contractUid, action: item.action, effectiveDate: item.effectiveDate, status: 'SCHEDULED' as const, scheduledUid }
  }
  if (contract.status === 'EXPIRED')
    await closeExpiredContractEmployeeStatusOnConnection(conn, item.contractUid,
      item.action === 'RESIGN' ? 'close_expired_resign' : 'close_expired_terminate', item, auth)
  else await transitionContractOnConnection(conn, item.contractUid, item.action === 'RESIGN' ? 'resign' : 'terminate', item, auth)
  return { contractUid: item.contractUid, action: item.action, effectiveDate: item.effectiveDate, status: 'APPLIED' as const }
}

export async function batchContractStatusChange(items: StatusChange[], auth: AuthContext, preview: boolean) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    // Stable employee-first locks serialize competing employee operations and batches.
    const uids = items.map((item) => item.contractUid).sort()
    const [employees] = await conn.query<RowDataPacket[]>(
      `SELECT DISTINCT e.id FROM employees e JOIN employee_contracts c ON c.employee_id=e.id
       WHERE c.uid IN (${uids.map(() => '?').join(',')}) ORDER BY e.id FOR UPDATE`, uids)
    const [contracts] = await conn.query<RowDataPacket[]>(
      `SELECT uid,employee_id FROM employee_contracts WHERE uid IN (${uids.map(() => '?').join(',')}) ORDER BY id FOR UPDATE`, uids)
    void employees
    if (new Set(contracts.map((contract) => String(contract.employee_id))).size !== contracts.length)
      throw new ApiError(422, 'Pilih satu kontrak saja untuk setiap karyawan.')
    if (preview) {
      const results = []
      for (const item of items) {
        await conn.query('SAVEPOINT status_change_preview')
        try {
          await processItem(conn, item, auth)
          results.push({ ...item, mode: item.effectiveDate > businessDate() ? 'SCHEDULED' : 'IMMEDIATE', valid: true })
        } catch (error) {
          if (!(error instanceof ApiError)) throw error
          results.push({ ...item, mode: item.effectiveDate > businessDate() ? 'SCHEDULED' : 'IMMEDIATE', valid: false, error: error.message })
        } finally { await conn.query('ROLLBACK TO SAVEPOINT status_change_preview') }
      }
      await conn.rollback()
      return { canSubmit: results.every((item) => item.valid), items: results }
    }
    const processed = []
    for (const item of items) processed.push(await processItem(conn, item, auth))
    await conn.commit()
    return { processed }
  } catch (error) {
    await conn.rollback()
    throw error
  } finally { conn.release() }
}
