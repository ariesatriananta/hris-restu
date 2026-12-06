import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { assertBpjsTransferAllowed, bpjsChargeScopeSql, loadBpjsTransferCandidates, moveMutableHomeBpjsSettlement, releaseBpjsTransfersForMutablePeriod, unpaidHomeRecurringComponentSql } from './payroll-bpjs-assistance.js'

describe('BPJS assistance allocation', () => {
  it('excludes recurring money already paid at home but preserves the next unpaid recurring period', () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.function('LAST_DAY', value => `${String(value).slice(0, 7)}-31`)
      db.exec(`CREATE TABLE sites(id INTEGER);
        CREATE TABLE employee_payroll_components(id INTEGER,employee_id INTEGER,effective_from TEXT,effective_to TEXT);
        CREATE TABLE payroll_periods(id INTEGER,site_id INTEGER,current_run_id INTEGER,status TEXT,employee_type_code TEXT,period_start TEXT,period_end TEXT,bpjs_contribution_month TEXT);
        CREATE TABLE payroll_employee_results(id INTEGER,employee_id INTEGER,payroll_period_id INTEGER,payroll_run_id INTEGER);
        CREATE TABLE payroll_employee_component_details(payroll_employee_result_id INTEGER,source_type TEXT,source_id INTEGER);
        INSERT INTO sites VALUES(1);
        INSERT INTO employee_payroll_components VALUES(7,9,'2026-01-01',NULL);
        INSERT INTO payroll_periods VALUES(10,1,100,'CLOSED','BORONGAN','2026-12-01','2026-12-06','2026-12-01'),
          (20,2,200,'CALCULATED','BORONGAN','2026-12-07','2026-12-13','2026-12-01');
        INSERT INTO payroll_employee_results VALUES(8,9,10,100);
        INSERT INTO payroll_employee_component_details VALUES(8,'RECURRING',7);`)
      const count = () => db.prepare(`SELECT COUNT(*) available FROM employee_payroll_components component CROSS JOIN sites home_site
        CROSS JOIN payroll_periods period WHERE period.id=20 AND ${unpaidHomeRecurringComponentSql()}`).get()!.available
      expect(count()).toBe(0)
      db.exec("INSERT INTO payroll_periods VALUES(11,1,NULL,'DRAFT','BORONGAN','2026-12-07','2026-12-13','2026-12-01')")
      expect(count()).toBe(1)
      db.exec("UPDATE payroll_periods SET status='CANCELLED' WHERE id=11")
      expect(count()).toBe(0)
      db.exec('UPDATE payroll_periods SET current_run_id=101 WHERE id=10')
      expect(count()).toBe(1)
    } finally { db.close() }
  })
  it('charges home by default, then charges only the explicitly authorized host period', () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.exec(`CREATE TABLE payroll_periods(id INTEGER,site_id INTEGER,period_end TEXT,bpjs_contribution_month TEXT);
        CREATE TABLE employee_employment_histories(id INTEGER,employee_id INTEGER,site_id INTEGER,effective_from TEXT,effective_to TEXT,status TEXT);
        CREATE TABLE payroll_employee_results(employee_id INTEGER,site_id INTEGER,payroll_period_id INTEGER);
        CREATE TABLE payroll_bpjs_transfer_authorizations(employee_id INTEGER,contribution_month TEXT,target_payroll_period_id INTEGER);
        INSERT INTO employee_employment_histories VALUES(1,7,1,'2026-01-01',NULL,'ACTIVE'),(2,7,2,'2026-12-01',NULL,'CANCELLED');
        INSERT INTO payroll_periods VALUES(10,1,'2026-12-06','2026-12-01'),(20,2,'2026-12-06','2026-12-01');
        INSERT INTO payroll_employee_results VALUES(7,1,10),(7,2,20);`)
      const query = `SELECT result.site_id site FROM payroll_employee_results result WHERE ${bpjsChargeScopeSql()} ORDER BY site`
      expect(db.prepare(query).all().map((row) => row.site)).toEqual([1])
      db.exec(`INSERT INTO payroll_bpjs_transfer_authorizations VALUES(7,'2026-12-01',20)`)
      expect(db.prepare(query).all().map((row) => row.site)).toEqual([2])
    } finally { db.close() }
  })

  const row = { employeeUid: 'synthetic', fullName: 'Karyawan Uji', homeSite: 'Semarang', wage: '3000000',
    roundingUnit: 100, healthRate: '1', jhtRate: '2', jpRate: '1', healthEnabled: 1, jhtEnabled: 1, jpEnabled: 1,
    homeAvailable: '0', hostAvailable: '150000', contributionMonth: '2026-12' }
  async function candidates(override = {}) {
    return loadBpjsTransferCandidates({ query: vi.fn().mockResolvedValue([[{ ...row, ...override }]]) } as never, 20)
  }
  it('uses home wage and all three portions for a whole charge, never splits it', async () => {
    const [candidate] = await candidates()
    expect(candidate).toMatchObject({ amount: '120000.00', homeSite: 'Semarang', canTransfer: true, authorized: false })
    expect(() => assertBpjsTransferAllowed(candidate)).not.toThrow()
  })
  it('blocks insufficient host earnings, funded home and another monthly settlement', async () => {
    for (const facts of [{ hostAvailable: '119999' }, { homeAvailable: '120000' }, { settledPeriodId: 10 }, { authorizedPeriodId: 30 }]) {
      const [candidate] = await candidates(facts)
      expect(candidate.canTransfer).toBe(false)
      expect(() => assertBpjsTransferAllowed(candidate)).toThrow()
    }
  })
  it('allows idempotent replay only for the same authorized target', async () => {
    const [candidate] = await candidates({ authorizedPeriodId: 20, settledPeriodId: 20 })
    expect(candidate.authorized).toBe(true)
    expect(candidate.canTransfer).toBe(false)
    expect(() => assertBpjsTransferAllowed(candidate)).not.toThrow()
    expect(() => assertBpjsTransferAllowed(undefined)).toThrow()
  })
  it('permits explicit transfer from an insufficient, unapproved home calculation', async () => {
    const [candidate] = await candidates({ settledPeriodId: 10, settledSiteId: 1, homeSiteId: 1, settledPeriodStatus: 'CALCULATED' })
    expect(candidate.canTransfer).toBe(true)
  })
  it.each(['APPROVED', 'CLOSED', 'CANCELLED'])('keeps %s home allocations immutable', async status => {
    const [candidate] = await candidates({ settledPeriodId: 10, settledSiteId: 1, homeSiteId: 1, settledPeriodStatus: status })
    expect(candidate.canTransfer).toBe(false)
  })
  it('moves one mutable monthly claim and invalidates its old home calculation atomically', async () => {
    const query = vi.fn().mockResolvedValueOnce([[{ id: 9, homePeriodId: 10, homeStatus: 'CALCULATED', homeSiteId: 1, targetSiteId: 2 }]]).mockResolvedValueOnce([[{ homeSiteId: 1 }]])
    const execute = vi.fn().mockResolvedValue([{ affectedRows: 1 }])
    await expect(moveMutableHomeBpjsSettlement({ query, execute } as never, { employeeId: 7, targetPeriodId: 20, actorId: 1 })).resolves.toBe(10)
    expect(execute.mock.calls[0][1]).toEqual([20, 2, 9])
    expect(execute.mock.calls[1][0]).toContain("current_run_id=NULL,status='DRAFT'")
    expect(execute.mock.calls[1][1]).toEqual([1, 10])
  })
  it('rechecks home ownership and locking immediately before moving the claim', async () => {
    const query = vi.fn().mockResolvedValueOnce([[{ id: 9, homePeriodId: 10, homeStatus: 'CLOSED', homeSiteId: 1, targetSiteId: 2 }]]).mockResolvedValueOnce([[{ homeSiteId: 1 }]])
    const execute = vi.fn()
    await expect(moveMutableHomeBpjsSettlement({ query, execute } as never, { employeeId: 7, targetPeriodId: 20, actorId: 1 })).rejects.toMatchObject({ status: 409 })
    expect(execute).not.toHaveBeenCalled()
  })
  it('restores a mutable home claim when its host payroll is reset', async () => {
    const query = vi.fn().mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ id: 4, settlementId: 9 }]]).mockResolvedValueOnce([[{ id: 10, siteId: 1, status: 'DRAFT' }]])
    const execute = vi.fn().mockResolvedValue([{ affectedRows: 1 }])
    await expect(releaseBpjsTransfersForMutablePeriod({ query, execute } as never, 20, 1)).resolves.toEqual([10])
    expect(execute.mock.calls[0][1]).toEqual([10, 1, 9])
    expect(execute.mock.calls[2][0]).toContain('DELETE FROM payroll_bpjs_transfer_authorizations')
  })
  it('releases a transfer with no previous home snapshot without orphaning a monthly charge', async () => {
    const query = vi.fn().mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ id: 4, settlementId: 9 }]]).mockResolvedValueOnce([[]]).mockResolvedValueOnce([[]])
    const execute = vi.fn().mockResolvedValue([{ affectedRows: 1 }])
    await expect(releaseBpjsTransfersForMutablePeriod({ query, execute } as never, 20, 1)).resolves.toEqual([])
    expect(execute.mock.calls[0][0]).toContain('DELETE FROM payroll_bpjs_monthly_settlements')
    expect(execute.mock.calls[1][0]).toContain('DELETE FROM payroll_bpjs_transfer_authorizations')
  })
  it('does not release an allocation connected to official payroll', async () => {
    const query = vi.fn().mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ id: 4, settlementId: 9 }]]).mockResolvedValueOnce([[{ id: 10, siteId: 1, status: 'APPROVED' }]])
    const execute = vi.fn()
    await expect(releaseBpjsTransfersForMutablePeriod({ query, execute } as never, 20, 1)).rejects.toMatchObject({ status: 409 })
    expect(execute).not.toHaveBeenCalled()
  })
})
