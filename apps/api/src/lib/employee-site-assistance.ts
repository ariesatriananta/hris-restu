import type { RowDataPacket } from 'mysql2'
import type { PoolConnection } from 'mysql2/promise'
import { ApiError } from './errors.js'

/** Caller locks the employee before changing assignments or operational facts. */
export async function assertNoSiteAssistance(conn: PoolConnection, employeeId: number, from: string, to?: string | null) {
  await conn.query('SELECT id FROM employees WHERE id=? FOR UPDATE', [employeeId])
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT uid FROM employee_site_assistances WHERE employee_id=? AND status='ACTIVE'
       AND effective_from<=COALESCE(?,'9999-12-31') AND COALESCE(effective_to,'9999-12-31')>=? LIMIT 1 FOR UPDATE`,
    [employeeId, to ?? null, from]
  )
  if (rows.length) throw new ApiError(409, 'Ada perbantuan site pada tanggal tersebut. Akhiri atau batalkan perbantuan terlebih dahulu.')
}

/** Never rewrite facts when a schedule changes. Guard only the affected dates. */
export async function assertAssistanceDatesUnused(conn: PoolConnection, employeeId: number, from: string, to: string | null, hostSiteId?: number) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT 'attendance' kind FROM attendance_records WHERE employee_id=? AND business_date BETWEEN ? AND COALESCE(?,'9999-12-31')
     UNION ALL SELECT 'production' kind FROM production_transactions WHERE employee_id=? AND business_date BETWEEN ? AND COALESCE(?,'9999-12-31')
     UNION ALL SELECT 'classification' kind FROM attendance_classification_requests WHERE employee_id=? AND approval_status IN ('PENDING','APPROVED')
       AND start_date<=COALESCE(?,'9999-12-31') AND end_date>=?
     UNION ALL SELECT 'finalization' kind FROM attendance_daily_finalization_runs finalization
       WHERE finalization.status IN ('RUNNING','SUCCEEDED') AND finalization.business_date BETWEEN ? AND COALESCE(?,'9999-12-31')
       AND (finalization.site_id=(SELECT current_site_id FROM employees WHERE id=?) OR finalization.site_id=?
         OR finalization.site_id IN (SELECT host_site_id FROM employee_site_assistances WHERE employee_id=? AND status='ACTIVE'))
     UNION ALL SELECT 'payroll' kind FROM payroll_employee_results result JOIN payroll_periods period ON period.id=result.payroll_period_id
       JOIN payroll_runs run ON run.id=result.payroll_run_id WHERE result.employee_id=? AND run.status<>'CANCELLED'
       AND period.period_start<=COALESCE(?,'9999-12-31') AND period.period_end>=? LIMIT 1`,
    [employeeId, from, to, employeeId, from, to, employeeId, to, from, from, to, employeeId, hostSiteId ?? null, employeeId, employeeId, to, from]
  )
  if (rows.length) throw new ApiError(409, 'Tanggal sudah memiliki absen, produksi, atau payroll. Selesaikan koreksi data terlebih dahulu.')
}

export function assistanceDatesOverlap(a: { from: string; to?: string | null }, b: { from: string; to?: string | null }) {
  return a.from <= (b.to ?? '9999-12-31') && b.from <= (a.to ?? '9999-12-31')
}

