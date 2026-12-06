import type { RowDataPacket } from 'mysql2'
import type { Pool, PoolConnection } from 'mysql2/promise'
import { ApiError } from './errors.js'
import { calculateBpjsPortion } from './payroll-bpjs-policy.js'

/** Home placement is deliberately read from permanent history, never the operational view. */
export function bpjsHomeSiteSql(employee = 'result.employee_id', date = '(SELECT period_end FROM payroll_periods WHERE id=result.payroll_period_id)') {
  return `(SELECT home.site_id FROM employee_employment_histories home
    WHERE home.employee_id=${employee} AND home.status='ACTIVE' AND home.effective_from<=${date}
      AND (home.effective_to IS NULL OR home.effective_to>=${date})
    ORDER BY home.effective_from DESC,home.id DESC LIMIT 1)`
}

// A recurring allowance paid in an earlier week is not spare cash. It can fund
// BPJS again only when another editable home period actually owes that component.
export function unpaidHomeRecurringComponentSql() {
  return `(NOT EXISTS (
    SELECT 1 FROM payroll_employee_component_details paid_component
    JOIN payroll_employee_results paid_result ON paid_result.id=paid_component.payroll_employee_result_id
    JOIN payroll_periods paid_home ON paid_home.id=paid_result.payroll_period_id AND paid_home.current_run_id=paid_result.payroll_run_id
    WHERE paid_component.source_type='RECURRING' AND paid_component.source_id=component.id
      AND paid_result.employee_id=component.employee_id AND paid_home.site_id=home_site.id AND paid_home.status='CLOSED'
      AND paid_home.period_start<=LAST_DAY(period.bpjs_contribution_month) AND paid_home.period_end>=period.bpjs_contribution_month
  ) OR EXISTS (
    SELECT 1 FROM payroll_periods unpaid_home WHERE unpaid_home.site_id=home_site.id
      AND unpaid_home.status IN ('DRAFT','CALCULATED') AND unpaid_home.employee_type_code=period.employee_type_code
      AND unpaid_home.period_start<=LAST_DAY(period.bpjs_contribution_month) AND unpaid_home.period_end>=period.bpjs_contribution_month
      AND component.effective_from<=unpaid_home.period_end AND (component.effective_to IS NULL OR component.effective_to>=unpaid_home.period_start)
  ))`
}

export async function loadBpjsTransferCandidates(executor: Pick<Pool | PoolConnection, 'query'>, periodId: number) {
  const [rows] = await executor.query<RowDataPacket[]>(
    `SELECT employee.uid employeeUid,employee.full_name fullName,home_site.name homeSite,home_site.code homeSiteCode,
      home_site.id homeSiteId,result.net_pay hostAvailable,
      transfer.target_payroll_period_id authorizedPeriodId,settlement.payroll_period_id settledPeriodId,
      settled_period.site_id settledSiteId,settled_period.status settledPeriodStatus,
      period.id periodId,DATE_FORMAT(period.bpjs_contribution_month,'%Y-%m') contributionMonth,
      wage.amount wage,policy.rounding_unit roundingUnit,
      policy.health_wage_ceiling healthCeiling,policy.jp_wage_ceiling jpCeiling,
      policy.health_employee_rate healthRate,policy.jht_employee_rate jhtRate,policy.jp_employee_rate jpRate,
      IF(enrollment.configuration_mode='CUSTOM',enrollment.health_employee_enabled,policy.health_employee_enabled) healthEnabled,
      IF(enrollment.configuration_mode='CUSTOM',enrollment.jht_employee_enabled,policy.jht_employee_enabled) jhtEnabled,
      IF(enrollment.configuration_mode='CUSTOM',enrollment.jp_employee_enabled,policy.jp_employee_enabled) jpEnabled,
      COALESCE((SELECT SUM(production.gross_amount) FROM production_transactions production
        WHERE production.employee_id=result.employee_id AND production.site_id=home_site.id
          AND production.status='POSTED'
          AND EXISTS (SELECT 1 FROM operational_employee_employment_histories production_history
            JOIN employee_types production_type ON production_type.id=production_history.employee_type_id AND production_type.code='BORONGAN'
            WHERE production_history.employee_id=production.employee_id AND production_history.site_id=production.site_id
              AND production_history.effective_from<=production.business_date
              AND (production_history.effective_to IS NULL OR production_history.effective_to>=production.business_date))
          AND NOT EXISTS (SELECT 1 FROM payroll_production_details paid_detail
            JOIN payroll_employee_results paid_result ON paid_result.id=paid_detail.payroll_employee_result_id
            JOIN payroll_periods paid_period ON paid_period.id=paid_result.payroll_period_id AND paid_period.current_run_id=paid_result.payroll_run_id
            WHERE paid_detail.production_transaction_id=production.id AND paid_period.status='CLOSED')
          AND production.business_date BETWEEN period.bpjs_contribution_month AND LAST_DAY(period.bpjs_contribution_month)),0)
      +COALESCE((SELECT SUM(IF(component_type.component_category='EARNING',component.amount,-component.amount))
        FROM employee_payroll_components component JOIN payroll_component_types component_type ON component_type.id=component.payroll_component_type_id
        WHERE component.employee_id=result.employee_id AND component.is_active=1
          AND component.effective_from<=LAST_DAY(period.bpjs_contribution_month)
          AND (component.effective_to IS NULL OR component.effective_to>=period.bpjs_contribution_month)
          AND ${unpaidHomeRecurringComponentSql()}),0)
      +COALESCE((SELECT SUM(IF(component_type.component_category='EARNING',manual.amount,-manual.amount))
        FROM payroll_period_manual_components manual JOIN payroll_component_types component_type ON component_type.id=manual.payroll_component_type_id
        JOIN payroll_periods home_period ON home_period.id=manual.payroll_period_id
        WHERE manual.employee_id=result.employee_id AND manual.status='ACTIVE' AND home_period.site_id=home_site.id
          AND home_period.status<>'CLOSED'
          AND home_period.period_start<=LAST_DAY(period.bpjs_contribution_month)
          AND home_period.period_end>=period.bpjs_contribution_month),0) homeAvailable
    FROM payroll_periods period
    JOIN payroll_runs run ON run.id=period.current_run_id AND run.status='COMPLETED'
    JOIN payroll_employee_results result ON result.payroll_run_id=run.id
    JOIN employees employee ON employee.id=result.employee_id
    JOIN sites home_site ON home_site.id=${bpjsHomeSiteSql()}
    JOIN payroll_bpjs_policies policy ON policy.policy_year=YEAR(period.bpjs_contribution_month) AND policy.status='ACTIVE'
    JOIN site_minimum_wages wage ON wage.site_id=home_site.id AND wage.wage_year=YEAR(period.bpjs_contribution_month) AND wage.status='ACTIVE'
    LEFT JOIN employee_bpjs_enrollments enrollment ON enrollment.employee_id=result.employee_id
    LEFT JOIN payroll_bpjs_transfer_authorizations transfer ON transfer.employee_id=result.employee_id AND transfer.contribution_month=period.bpjs_contribution_month
    LEFT JOIN payroll_bpjs_monthly_settlements settlement ON settlement.employee_id=result.employee_id AND settlement.contribution_month=period.bpjs_contribution_month
    LEFT JOIN payroll_periods settled_period ON settled_period.id=settlement.payroll_period_id
    WHERE period.id=? AND period.deduct_bpjs=1 AND period.employee_type_code='BORONGAN'
      AND home_site.id<>period.site_id
      AND EXISTS (SELECT 1 FROM employee_site_assistances assistance
        WHERE assistance.employee_id=result.employee_id AND assistance.host_site_id=period.site_id
          AND assistance.home_site_id=home_site.id AND assistance.status='ACTIVE'
          AND assistance.effective_from<=period.period_end
          AND (assistance.effective_to IS NULL OR assistance.effective_to>=period.period_start))
    ORDER BY employee.full_name`, [periodId])
  return rows.map((row) => {
    const contribution = (['health', 'jht', 'jp'] as const).reduce((total, kind) => total + calculateBpjsPortion({
      wage: Number(row.wage), rate: Number(row[`${kind}Rate`]), enabled: Number(row[`${kind}Enabled`]) === 1,
      ceiling: kind === 'jht' ? null : row[`${kind}Ceiling`] == null ? null : Number(row[`${kind}Ceiling`]),
      roundingUnit: Number(row.roundingUnit),
    }), 0)
    const authorized = Number(row.authorizedPeriodId) === periodId
    const mutableHomeSettlement = Number(row.settledSiteId) === Number(row.homeSiteId)
      && ['DRAFT', 'CALCULATED'].includes(String(row.settledPeriodStatus))
    const blockedReason = authorized ? null : row.settledPeriodId && !mutableHomeSettlement ? 'BPJS sudah dialokasikan.'
      : row.authorizedPeriodId ? 'BPJS dialihkan ke periode lain.'
        : contribution <= 0 ? 'Tidak ada iuran karyawan.'
          : Number(row.homeAvailable) >= contribution ? 'Penghasilan site asal masih cukup.'
            : Number(row.hostAvailable) < contribution ? 'Penghasilan tujuan tidak cukup.' : null
    return { employeeUid: String(row.employeeUid), fullName: String(row.fullName), homeSite: String(row.homeSite),
      homeSiteCode: String(row.homeSiteCode),
      contributionMonth: String(row.contributionMonth), amount: contribution.toFixed(2), homeAvailable: String(row.homeAvailable),
      hostAvailable: String(row.hostAvailable), authorized, canTransfer: !authorized && !blockedReason, blockedReason }
  })
}

/** Caller holds the BPJS policy and employee locks; official home payroll is immutable. */
export async function moveMutableHomeBpjsSettlement(conn: PoolConnection, input: {
  employeeId: number; targetPeriodId: number; actorId: number
}) {
  const [rows] = await conn.query<RowDataPacket[]>(`SELECT settlement.id,settlement.payroll_period_id homePeriodId,
      home.status homeStatus,home.site_id homeSiteId,target.site_id targetSiteId
    FROM payroll_bpjs_monthly_settlements settlement JOIN payroll_periods home ON home.id=settlement.payroll_period_id
    JOIN payroll_periods target ON target.id=? AND target.bpjs_contribution_month=settlement.contribution_month
    WHERE settlement.employee_id=? AND settlement.payroll_period_id<>target.id FOR UPDATE`, [input.targetPeriodId, input.employeeId])
  if (!rows.length) return null
  const row = rows[0]
  const [home] = await conn.query<RowDataPacket[]>(`SELECT ${bpjsHomeSiteSql('?', '(SELECT period_end FROM payroll_periods WHERE id=?)')} homeSiteId`, [input.employeeId, input.targetPeriodId, input.targetPeriodId])
  if (Number(row.homeSiteId) !== Number(home[0]?.homeSiteId) || !['DRAFT', 'CALCULATED'].includes(String(row.homeStatus))) {
    throw new ApiError(409, 'BPJS sudah masuk payroll terkunci atau site lain.')
  }
  await conn.execute(`UPDATE payroll_bpjs_monthly_settlements SET payroll_period_id=?,site_id=? WHERE id=?`, [input.targetPeriodId, row.targetSiteId, row.id])
  await conn.execute(`UPDATE payroll_periods SET current_run_id=NULL,status='DRAFT',updated_by=? WHERE id=? AND status IN ('DRAFT','CALCULATED')`, [input.actorId, row.homePeriodId])
  return Number(row.homePeriodId)
}

/** Called by cancel/reset after target snapshots are cleared; restore only unapproved home claims. */
export async function releaseBpjsTransfersForMutablePeriod(conn: PoolConnection, periodId: number, actorId: number, allowedSiteCodes?: string[]) {
  await conn.query("SELECT id FROM payroll_bpjs_policies WHERE status='ACTIVE' ORDER BY id FOR UPDATE")
  const [transfers] = await conn.query<RowDataPacket[]>(`SELECT transfer.id,settlement.id settlementId
    FROM payroll_bpjs_transfer_authorizations transfer LEFT JOIN payroll_bpjs_monthly_settlements settlement
      ON settlement.employee_id=transfer.employee_id AND settlement.contribution_month=transfer.contribution_month
    WHERE transfer.target_payroll_period_id=? FOR UPDATE`, [periodId])
  const restoredHomePeriodIds: number[] = []
  for (const transfer of transfers) {
    if (transfer.settlementId) {
      const [homes] = await conn.query<RowDataPacket[]>(`SELECT DISTINCT home.id,home.site_id siteId,home.status,site.code siteCode
        FROM payroll_employee_bpjs_details detail JOIN payroll_employee_results result ON result.id=detail.payroll_employee_result_id
        JOIN payroll_periods home ON home.id=result.payroll_period_id
        JOIN sites site ON site.id=home.site_id
        WHERE detail.payroll_bpjs_settlement_id=? AND home.id<>? FOR UPDATE`, [transfer.settlementId, periodId])
      if (homes.length > 1 || homes.some(home => !['DRAFT', 'CALCULATED'].includes(String(home.status)))) {
        throw new ApiError(409, 'Alokasi BPJS terkait payroll terkunci. Periksa periode asal terlebih dahulu.')
      }
      if (allowedSiteCodes && homes.some(home => !allowedSiteCodes.includes(String(home.siteCode)))) {
        throw new ApiError(403, 'Pemulihan BPJS memerlukan akses site asal.')
      }
      if (homes[0]) {
        await conn.execute('UPDATE payroll_bpjs_monthly_settlements SET payroll_period_id=?,site_id=? WHERE id=?', [homes[0].id, homes[0].siteId, transfer.settlementId])
        await conn.execute("UPDATE payroll_periods SET current_run_id=NULL,status='DRAFT',updated_by=? WHERE id=?", [actorId, homes[0].id])
        restoredHomePeriodIds.push(Number(homes[0].id))
      } else {
        const [details] = await conn.query<RowDataPacket[]>('SELECT id FROM payroll_employee_bpjs_details WHERE payroll_bpjs_settlement_id=? LIMIT 1', [transfer.settlementId])
        if (details.length) throw new ApiError(409, 'Periode memiliki snapshot BPJS. Gunakan Reset Payroll terlebih dahulu.')
        await conn.execute('DELETE FROM payroll_bpjs_monthly_settlements WHERE id=?', [transfer.settlementId])
      }
    }
    await conn.execute('DELETE FROM payroll_bpjs_transfer_authorizations WHERE id=?', [transfer.id])
  }
  return restoredHomePeriodIds
}

export function assertBpjsTransferAllowed(candidate: Awaited<ReturnType<typeof loadBpjsTransferCandidates>>[number] | undefined) {
  if (!candidate) throw new ApiError(409, 'Hitung payroll tujuan dan periksa penugasan perbantuan terlebih dahulu.')
  if (!candidate.authorized && !candidate.canTransfer) throw new ApiError(409, candidate.blockedReason ?? 'Pengalihan BPJS tidak dapat dilakukan.')
}

export function bpjsChargeScopeSql(alias = 'result') {
  return `((
    ${bpjsHomeSiteSql(`${alias}.employee_id`, `(SELECT period_end FROM payroll_periods WHERE id=${alias}.payroll_period_id)`)}=${alias}.site_id
    AND NOT EXISTS (SELECT 1 FROM payroll_bpjs_transfer_authorizations transfer
      WHERE transfer.employee_id=${alias}.employee_id
        AND transfer.contribution_month=(SELECT bpjs_contribution_month FROM payroll_periods WHERE id=${alias}.payroll_period_id)
        AND transfer.target_payroll_period_id<>${alias}.payroll_period_id)
  ) OR EXISTS (SELECT 1 FROM payroll_bpjs_transfer_authorizations transfer
    WHERE transfer.employee_id=${alias}.employee_id
      AND transfer.contribution_month=(SELECT bpjs_contribution_month FROM payroll_periods WHERE id=${alias}.payroll_period_id)
      AND transfer.target_payroll_period_id=${alias}.payroll_period_id))`
}
