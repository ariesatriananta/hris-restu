import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { errorHandler } from '../lib/errors.js'
import type { AuthContext } from '../middleware/authenticate.js'
import { payrollPeriodsRouter } from './payroll-periods.js'

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
  beginTransaction: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  release: vi.fn(),
  audit: vi.fn(),
  readiness: vi.fn(),
}))

const connection = {
  query: mocks.query,
  execute: mocks.execute,
  beginTransaction: mocks.beginTransaction,
  commit: mocks.commit,
  rollback: mocks.rollback,
  release: mocks.release,
}

vi.mock('../db.js', () => ({
  pool: {
    query: mocks.query,
    execute: mocks.execute,
    getConnection: vi.fn(async () => connection),
  },
}))
vi.mock('../lib/audit.js', () => ({ writeAudit: mocks.audit }))
vi.mock('../lib/payroll-readiness.js', () => ({
  evaluatePayrollReadiness: mocks.readiness,
}))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (
    _req: express.Request,
    _res: express.Response,
    next: express.NextFunction
  ) => next(),
  requirePermission:
    (permission: string) =>
    (
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      const context = res.locals.auth as AuthContext
      if (
        !context.roles.includes('SUPER_ADMIN') &&
        !context.permissions.includes(permission)
      ) {
        return res.status(403).json({ message: 'Izin ditolak.' })
      }
      next()
    },
}))

const readiness = {
  status: 'READY',
  evaluatedAt: '2026-08-28T00:00:00.000Z',
  populationCount: 12,
  productionEmployeeCount: 12,
  componentOnlyEmployeeCount: 0,
  blockerCount: 0,
  warningCount: 0,
  blockers: [],
  warnings: [],
  facts: {
    periodFinished: true,
    expectedAttendanceDays: 5,
    finalizedAttendanceDays: 5,
    pendingAttendanceCorrections: 0,
    pendingAttendanceClassifications: 0,
    ambiguousEmploymentEmployees: 0,
    conflictingProductionTransactions: 0,
    unsupportedFormulaComponents: 0,
    missingBankAccounts: 0,
    postedTransactionCount: 20,
    productionGrossAmount: 500000,
    activeComponentCount: 2,
    recurringComponentCount: 2,
    missingEmploymentHistoryEmployees: 0,
    timeBasedEmployeeCount: 0,
    payablePresentDays: 0,
    offdayPresentDays: 0,
    missingBaseAmountEmployees: 0,
    ambiguousBaseAmountEmployees: 0,
    invalidContractEmployees: 0,
    duplicateAttendanceEmployees: 0,
    attendance: { absent: 0, late: 0, earlyLeave: 0 },
  },
}

function auth(input: Partial<AuthContext> = {}): AuthContext {
  return {
    id: 7,
    uid: 'user-uid',
    name: 'Payroll User',
    email: null,
    roles: ['PAYROLL_FINANCE'],
    permissions: ['payroll.view', 'payroll.calculate'],
    siteAccess: ['JEPARA'],
    ...input,
  }
}

async function request(
  path: string,
  options: { method?: string; body?: unknown; auth?: AuthContext } = {}
) {
  const app = express()
  app.use(express.json())
  app.use((_req, res, next) => {
    res.locals.auth = options.auth ?? auth()
    next()
  })
  app.use('/api/payroll', payrollPeriodsRouter)
  app.use(errorHandler)
  const server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  try {
    const port = (server.address() as AddressInfo).port
    return await fetch(`http://127.0.0.1:${port}/api/payroll${path}`, {
      method: options.method ?? 'GET',
      headers: { 'content-type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    )
  }
}

const periodRow = {
  id: 15,
  uid: '77be2e0a-3551-44df-8b5e-949e517bd31a',
  siteId: 2,
  siteUid: '5234ecda-810a-4f24-8353-b2c39e90e825',
  siteCode: 'JEPARA',
  siteName: 'Jepara',
  periodCode: 'PAY-JEPARA-20260801-20260807-ABCD1234',
  periodName: 'Payroll Jepara 1-7 Agustus',
  periodStart: '2026-08-01',
  periodEnd: '2026-08-07',
  paymentDate: '2026-08-08',
  payrollBasis: 'PIECE_RATE',
  payFrequency: 'WEEKLY',
  employeeType: 'BORONGAN',
  policySnapshot: null,
  status: 'DRAFT',
  notes: null,
  createdAt: '2026-08-28T00:00:00.000Z',
  cancelledAt: null,
  cancellationReason: null,
}

describe('Payroll periods API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.readiness.mockResolvedValue(structuredClone(readiness))
    mocks.beginTransaction.mockResolvedValue(undefined)
    mocks.commit.mockResolvedValue(undefined)
    mocks.rollback.mockResolvedValue(undefined)
    mocks.release.mockReturnValue(undefined)
  })

  it('membatasi metadata site untuk Payroll Finance', async () => {
    mocks.query.mockResolvedValueOnce([
      [{ uid: periodRow.siteUid, code: 'JEPARA', name: 'Jepara' }],
    ])
    const response = await request('/periods/meta')
    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).toContain('s.code IN (?)')
    expect(mocks.query.mock.calls[0]?.[1]).toEqual(['JEPARA'])
  })

  it('membuat DRAFT PIECE_RATE dengan lock site dan audit', async () => {
    mocks.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql)
      if (statement.includes('FROM sites WHERE uid=?'))
        return [
          [{ id: 2, uid: periodRow.siteUid, code: 'JEPARA', name: 'Jepara' }],
        ]
      if (
        statement.includes('FROM payroll_periods') &&
        statement.includes('LIMIT 1 FOR UPDATE')
      )
        return [[]]
      if (statement.includes('FROM payroll_policy_versions'))
        return [
          [
            {
              id: 8,
              uid: '11111111-1111-4111-8111-111111111111',
              siteId: 2,
              employeeType: 'BORONGAN',
              wageBasis: 'PIECE_RATE',
              payFrequency: 'WEEKLY',
              cutoffType: 'WEEK_END',
              cutoffDay: null,
              weekStartsOn: 1,
              prorateBasis: 'NONE',
              attendancePayRule: 'INFORMATIONAL',
              deductionDivisor: 'NONE',
              roundingMode: 'HALF_UP',
              roundingScale: 0,
              currency: 'IDR',
              effectiveFrom: '2026-01-01',
              effectiveTo: null,
            },
          ],
        ]
      if (statement.includes('WHERE pp.uid=?')) return [[periodRow]]
      return [[]]
    })
    mocks.execute
      .mockResolvedValueOnce([{ insertId: 15 }])
      .mockResolvedValueOnce([{}])
    const response = await request('/periods', {
      method: 'POST',
      body: {
        siteUid: periodRow.siteUid,
        periodStart: '2026-08-01',
        periodEnd: '2026-08-07',
        paymentDate: '2026-08-08',
      },
    })
    expect(response.status).toBe(201)
    expect(String(mocks.query.mock.calls[0]?.[0])).toContain('FOR UPDATE')
    expect(String(mocks.execute.mock.calls[0]?.[0])).toContain(
      'employee_type_code'
    )
    expect(String(mocks.execute.mock.calls[1]?.[0])).toContain(
      'payroll_period_policy_snapshots'
    )
    expect(mocks.audit).toHaveBeenCalledOnce()
    expect(mocks.commit).toHaveBeenCalledOnce()
  })

  it('menolak site di luar akses saat membuat periode', async () => {
    mocks.query.mockResolvedValueOnce([
      [{ id: 3, uid: periodRow.siteUid, code: 'KLATEN', name: 'Klaten' }],
    ])
    const response = await request('/periods', {
      method: 'POST',
      body: {
        siteUid: periodRow.siteUid,
        periodStart: '2026-08-01',
        periodEnd: '2026-08-07',
      },
    })
    expect(response.status).toBe(403)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })

  it('hanya mengizinkan pembatalan periode DRAFT', async () => {
    mocks.query.mockResolvedValueOnce([
      [{ ...periodRow, status: 'CALCULATED' }],
    ])
    const response = await request(`/periods/${periodRow.uid}/cancel`, {
      method: 'POST',
      body: { reason: 'Periode salah dibuat.' },
    })
    expect(response.status).toBe(409)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })

  it('pembatalan DRAFT melepaskan otorisasi BPJS tujuan sebelum membatalkan periode', async () => {
    mocks.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql)
      if (statement.includes('WHERE pp.uid=?')) return [[{ ...periodRow, status: 'DRAFT' }]]
      if (statement.includes('FROM payroll_bpjs_transfer_authorizations transfer')) return [[{ id: 4, settlementId: 9 }]]
      return [[]]
    })
    const response = await request(`/periods/${periodRow.uid}/cancel`, {
      method: 'POST', body: { reason: 'Periode tujuan salah dibuat.' },
    })
    expect(response.status).toBe(200)
    const statements = mocks.execute.mock.calls.map(([sql]) => String(sql))
    const release = statements.findIndex(sql => sql.includes('DELETE FROM payroll_bpjs_transfer_authorizations'))
    const cancel = statements.findIndex(sql => sql.includes("SET status='CANCELLED'"))
    expect(release).toBeGreaterThanOrEqual(0)
    expect(cancel).toBeGreaterThan(release)
    expect(mocks.commit).toHaveBeenCalledOnce()
  })

  it('SUPER_ADMIN melewati permission dan akses site', async () => {
    mocks.query.mockResolvedValueOnce([
      [{ uid: periodRow.siteUid, code: 'KLATEN', name: 'Klaten' }],
    ])
    const response = await request('/periods/meta', {
      auth: auth({ roles: ['SUPER_ADMIN'], permissions: [], siteAccess: [] }),
    })
    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).not.toContain('s.code IN')
  })

  it('menolak preview reset untuk akun selain SUPER_ADMIN', async () => {
    const response = await request(`/periods/${periodRow.uid}/reset-preview`)
    expect(response.status).toBe(403)
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('menampilkan dampak reset untuk SUPER_ADMIN', async () => {
    mocks.query
      .mockResolvedValueOnce([[periodRow]])
      .mockResolvedValueOnce([[{
        runs: 2,
        processingRuns: 0,
        employeeResults: 12,
        manualComponents: 1,
        approvals: 1,
        workflowActions: 2,
        outputAudits: 1,
        bpjsSettlements: 12,
        productionTransactions: 20,
      }]])
    const response = await request(`/periods/${periodRow.uid}/reset-preview`, {
      auth: auth({ roles: ['SUPER_ADMIN'], permissions: [], siteAccess: [] }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      data: expect.objectContaining({
        periodCode: periodRow.periodCode,
        runs: 2,
        productionTransactions: 20,
        canReset: true,
        blockerMessage: null,
      }),
    })
  })

  it('memblokir reset ketika masih ada run PROCESSING', async () => {
    mocks.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql)
      if (statement.includes('WHERE pp.uid=?')) return [[periodRow]]
      if (statement.includes('processingRuns'))
        return [[{ runs: 1, processingRuns: 1 }]]
      return [[]]
    })
    const response = await request(`/periods/${periodRow.uid}/reset`, {
      method: 'POST',
      auth: auth({ roles: ['SUPER_ADMIN'], permissions: [], siteAccess: [] }),
      body: {
        confirmation: periodRow.periodCode,
        reason: 'Mengulang pengujian Payroll.',
      },
    })
    expect(response.status).toBe(409)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })

  it('SUPER_ADMIN mereset periode end-to-end dan menulis audit DELETE', async () => {
    mocks.query.mockImplementation(async (sql: unknown) => {
      const statement = String(sql)
      if (statement.includes('WHERE pp.uid=?')) return [[periodRow]]
      if (statement.includes('FROM payroll_bpjs_transfer_authorizations transfer')) return [[{ id: 4, settlementId: 9 }]]
      if (statement.includes('SELECT DISTINCT home.id')) return [[{ id: 99, siteId: 1, status: 'CALCULATED', siteCode: 'SEMARANG' }]]
      if (statement.includes('processingRuns'))
        return [[{
          runs: 2,
          processingRuns: 0,
          employeeResults: 12,
          manualComponents: 1,
          approvals: 1,
          workflowActions: 2,
          outputAudits: 1,
          bpjsSettlements: 12,
          productionTransactions: 20,
        }]]
      if (statement.includes('(SELECT COUNT(*) FROM payroll_periods WHERE id=?)'))
        return [[{
          periods: 0,
          runs: 0,
          results: 0,
          approvals: 0,
          actions: 0,
          outputs: 0,
          manualComponents: 0,
          policySnapshots: 0,
          companySnapshots: 0,
          bpjsSettlements: 0,
        }]]
      return [[]]
    })
    mocks.execute.mockImplementation(async (sql: unknown) => {
      const statement = String(sql)
      if (statement.includes('UPDATE production_transactions'))
        return [{ affectedRows: 20 }]
      if (statement.includes('DELETE FROM payroll_periods WHERE id=?'))
        return [{ affectedRows: 1 }]
      return [{ affectedRows: 0 }]
    })

    const response = await request(`/periods/${periodRow.uid}/reset`, {
      method: 'POST',
      auth: auth({ roles: ['SUPER_ADMIN'], permissions: [], siteAccess: [] }),
      body: {
        confirmation: periodRow.periodCode,
        reason: 'Mengulang pengujian Payroll.',
      },
    })
    expect(response.status).toBe(200)
    expect(mocks.commit).toHaveBeenCalledOnce()
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DELETE',
        table: 'payroll_periods',
        reason: 'Mengulang pengujian Payroll.',
      }),
      connection
    )
    expect(
      mocks.execute.mock.calls.some((call) =>
        String(call[0]).includes('DELETE FROM payroll_employee_results')
      )
    ).toBe(true)
    expect(
      mocks.execute.mock.calls.some((call) =>
        String(call[0]).includes('payroll_locked_at=NULL')
      )
    ).toBe(true)
    const responseBody = await response.json() as { data: { homeRequiresRecalculation: boolean } }
    expect(responseBody.data.homeRequiresRecalculation).toBe(true)
    const statements = mocks.execute.mock.calls.map(([sql]) => String(sql))
    const clearHostSnapshot = statements.findIndex(sql => sql.includes('DELETE detail FROM payroll_employee_bpjs_details'))
    const restoreHome = statements.findIndex(sql => sql.includes('UPDATE payroll_bpjs_monthly_settlements SET payroll_period_id'))
    const deleteHost = statements.findIndex(sql => sql.includes('DELETE FROM payroll_periods WHERE id=?'))
    expect(restoreHome).toBeGreaterThan(clearHostSnapshot)
    expect(deleteHost).toBeGreaterThan(restoreHome)
  })
})
