import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, expect, it, vi } from 'vitest'
import { errorHandler } from '../lib/errors.js'

const db = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn(), audit: vi.fn(), getConnection: vi.fn() }))
vi.mock('../lib/employee-number.js', () => ({
  reserveEmployeeNumber: vi.fn(async () => 'TEST-001'),
  EmployeeNumberSequenceExhaustedError: class extends Error {},
}))
vi.mock('../db.js', () => ({ pool: db }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://example.invalid' } }))
vi.mock('../lib/audit.js', () => ({ writeAudit: db.audit }))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.locals.auth = { id: 1, roles: ['HR'], permissions: ['employees.manage'], siteAccess: ['JEPARA'] }
    next()
  },
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}))
import { employeesRouter } from './employees.js'

const base = { fullName: 'Synthetic employee', employeeType: 'BORONGAN', employeeStatus: 'ACTIVE',
  site: 'JEPARA', joinDate: '2026-12-01', gender: 'FEMALE', educationLevel: 'PRIMARY' }

beforeEach(() => {
  vi.resetAllMocks()
  db.query.mockResolvedValue([[{ id: 1, uid: 'synthetic', employeeNumber: 'TEST-001', siteId: 1,
    site: 'JEPARA', joinDate: '2026-12-01', isPocokan: 1, originFactory: 'Synthetic factory' }]])
  db.getConnection.mockResolvedValue({ query: db.query, execute: db.execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() })
  db.execute.mockImplementation(async (sql: string, params: unknown[]) => {
    // Catch positional SQL regressions without opening a database connection.
    expect(sql.match(/\?/g)?.length).toBe(params.length)
    return [{ affectedRows: 1 }]
  })
})

async function update(fields: Record<string, unknown>, method = 'PATCH', path = method === 'PATCH' ? '/synthetic' : '') {
  const app = express()
  app.use(express.json())
  app.use('/employees', employeesRouter)
  app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  try {
    return await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/employees${path}`, {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...base, ...fields }),
    })
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
}

it('preserves omitted Pocokan fields in legacy edits and records before/after audit', async () => {
  expect((await update({})).status).toBe(204)
  expect(db.execute.mock.calls[0][1].slice(0, 2)).toEqual([true, 'Synthetic factory'])
  expect(db.audit.mock.calls[0][0]).toMatchObject({
    beforeData: { isPocokan: true, originFactory: 'Synthetic factory' },
    afterData: { isPocokan: true, originFactory: 'Synthetic factory' },
  })
})

it('clears factory when Pocokan is disabled and leaves employment fields unchanged', async () => {
  expect((await update({ isPocokan: false, originFactory: 'ignored' })).status).toBe(204)
  expect(db.execute.mock.calls[0][1].slice(0, 2)).toEqual([false, null])
  const sql = db.execute.mock.calls[0][0] as string
  expect(sql).not.toContain('employee_type_id=')
  expect(sql).not.toContain('employee_status_id=')
})

it('permits clearing optional factory while retaining Pocokan status', async () => {
  expect((await update({ isPocokan: true, originFactory: '' })).status).toBe(204)
  expect(db.execute.mock.calls[0][1].slice(0, 2)).toEqual([true, null])
})

it('rejects invalid boolean and oversized factory before reading employee data', async () => {
  expect((await update({ isPocokan: 'false' })).status).toBe(422)
  expect((await update({ originFactory: 'a'.repeat(151) })).status).toBe(422)
  expect(db.query).not.toHaveBeenCalled()
  expect(db.execute).not.toHaveBeenCalled()
})

it.each([
  [{}, false, null],
  [{ isPocokan: true, originFactory: ' Synthetic factory ' }, true, 'Synthetic factory'],
  [{ isPocokan: false, originFactory: 'discard' }, false, null],
  [{ isPocokan: true, originFactory: '' }, true, null],
])('creates metadata without changing inactive registration or initial employment (%j)', async (fields, flag, factory) => {
  const conn = { execute: db.execute, query: vi.fn(async (sql: string) => sql.includes('SELECT full_name fullName,nickname') ? [[]] : [[{ id: 1 }]]),
    beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() }
  db.getConnection.mockResolvedValue(conn)
  db.query.mockResolvedValueOnce([[{ siteId: 1, employeeNumberPrefix: 'TST', typeId: 2, statusId: 3 }]])
    .mockResolvedValueOnce([[{ id: 5 }]])
  const response = await update({ ...fields, employeeStatus: 'INACTIVE', productionModuleSectionUid: '11111111-1111-4111-8111-111111111111' }, 'POST')
  expect(response.status).toBe(201)
  const [sql, values] = db.execute.mock.calls[0] as [string, unknown[]]
  const columns = sql.split('employees(')[1].split(') VALUES')[0].split(',')
  expect(values[columns.indexOf('is_pocokan')]).toBe(flag)
  expect(values[columns.indexOf('origin_factory')]).toBe(factory)
  expect(values[columns.indexOf('employee_status_id')]).toBe(3)
  expect(db.execute.mock.calls[1][0]).toContain('INSERT INTO employee_employment_histories')
  expect(conn.commit).toHaveBeenCalledOnce()
  expect(conn.release).toHaveBeenCalledOnce()
})

it('imports spreadsheet Ya plus factory through normalization into the employee INSERT', async () => {
  const conn = { execute: db.execute, query: vi.fn(async (sql: string) => sql.includes('SELECT full_name fullName,nickname') ? [[]] : [[{ id: 1 }]]),
    beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() }
  db.getConnection.mockResolvedValue(conn)
  db.query.mockResolvedValueOnce([[{ site: 'JEPARA', department: 'Synthetic department', position: 'Synthetic position',
    productionModuleSectionUid: '11111111-1111-4111-8111-111111111111' }]])
    .mockResolvedValueOnce([[{ siteId: 1, employeeNumberPrefix: 'TST', typeId: 2, statusId: 3 }]])
    .mockResolvedValueOnce([[{ id: 5 }]])
  const { employeeStatus: _status, ...row } = base
  const response = await update({ items: [{ ...row, isPocokan: 'Ya', originFactory: ' Synthetic factory ',
    departmentCode: 'TEST', positionCode: 'TEST', productionModuleCode: 'TEST', productionSectionCode: 'TEST' }] }, 'POST', '/import')
  expect(response.status).toBe(201)
  const [sql, values] = db.execute.mock.calls[0] as [string, unknown[]]
  const columns = sql.split('employees(')[1].split(') VALUES')[0].split(',')
  expect(values[columns.indexOf('is_pocokan')]).toBe(true)
  expect(values[columns.indexOf('origin_factory')]).toBe('Synthetic factory')
  expect(db.audit.mock.calls[0][0].afterData).toEqual({ isPocokan: true, originFactory: 'Synthetic factory' })
  expect(conn.commit).toHaveBeenCalledOnce()
  expect(conn.release).toHaveBeenCalledOnce()
})
