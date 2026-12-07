import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, expect, it, vi } from 'vitest'
import { errorHandler } from '../lib/errors.js'

const mock = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn(), getConnection: vi.fn(), audit: vi.fn(), claim: vi.fn(), lock: vi.fn(), reserve: vi.fn() }))
vi.mock('../db.js', () => ({ pool: mock }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://example.invalid' } }))
vi.mock('../lib/audit.js', () => ({ writeAudit: mock.audit }))
vi.mock('../lib/employee-identity.js', () => ({ claimEmployeeIdentityKeys: mock.claim, lockEmployeeIdentity: mock.lock }))
vi.mock('../lib/employee-number.js', () => ({ reserveEmployeeNumber: mock.reserve, EmployeeNumberSequenceExhaustedError: class extends Error {} }))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.locals.auth = { id: 1, roles: ['HR'], permissions: ['employees.manage'], siteAccess: ['JEPARA'] }
    next()
  },
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}))
import { employeesRouter } from './employees.js'

const oldUid = '11111111-1111-4111-8111-111111111111'
const newUid = '22222222-2222-4222-8222-222222222222'
const employee = { fullName: 'Synthetic employee', employeeType: 'BORONGAN', employeeStatus: 'INACTIVE', site: 'JEPARA', joinDate: '2026-12-07', gender: 'FEMALE', educationLevel: 'PRIMARY', nationalIdNumber: '0000000000000001', productionModuleSectionUid: '33333333-3333-4333-8333-333333333333' }
let periods: Array<Record<string, unknown>>
let contracts: Array<Record<string, unknown>>
let mutations: Array<Record<string, unknown>>
let statuses: Array<Record<string, unknown>>
let sourceSite: string
const conn = { query: vi.fn(), execute: mock.execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() }

beforeEach(() => {
  vi.resetAllMocks()
  periods = [{ id: 1, uid: oldUid, employeeNumber: 'TEST-OLD', employeeStatus: 'RESIGNED', resignDate: '2026-12-06', previousEmployeeId: null, site: 'JEPARA' }]
  contracts = []; mutations = []; statuses = []; sourceSite = 'JEPARA'
  mock.getConnection.mockResolvedValue(conn)
  mock.reserve.mockResolvedValue('TEST-NEW')
  mock.query.mockImplementation(async (sql: string) => {
    if (sql.includes('COALESCE(e.identity_uid')) return [[{ uid: oldUid, identityUid: oldUid, site: sourceSite }]]
    if (sql.includes('employee_number_prefix')) return [[{ siteId: 1, typeId: 2, statusId: 3, employeeNumberPrefix: 'TST' }]]
    if (sql.includes('production_module_sections')) return [[{ id: 5 }]]
    return [[]]
  })
  conn.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT full_name fullName,nickname')) return [[{ fullName: employee.fullName, nickname: 'Synthetic employee [4]' }]]
    if (sql.includes('previousEmployeeId')) return [periods]
    if (sql.includes('FROM employee_contracts')) return [contracts]
    if (sql.includes('FROM scheduled_employee_mutations')) return [mutations]
    if (sql.includes('FROM scheduled_employee_status_changes')) return [statuses]
    if (sql.includes('SELECT id FROM employees WHERE uid')) return [[{ id: 2 }]]
    return [[]]
  })
  mock.execute.mockImplementation(async (sql: string, params: unknown[]) => {
    expect(sql.match(/\?/g)?.length).toBe(params.length)
    return [{ affectedRows: 1 }]
  })
})

async function request(body: unknown = { employee, confirmation: 'TEST-OLD' }, method = 'POST') {
  const app = express(); app.use(express.json()); app.use('/employees', employeesRouter); app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/employees/${oldUid}${method === 'POST' ? '/rehire' : ''}`, { method, headers: { 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, body: await response.json() as Record<string, unknown> }
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
}

it('creates a new inactive employment with the same identity and fresh number; source and operational histories remain untouched', async () => {
  const result = await request()
  expect(result.status).toBe(201)
  expect(result.body).toMatchObject({ employeeNumber: 'TEST-NEW' })
  expect(result.body.uid).not.toBe(oldUid)
  expect(mock.lock).toHaveBeenCalledWith(conn, oldUid)
  expect(mock.claim).toHaveBeenCalledWith(conn, expect.objectContaining({ identityUid: oldUid, nationalIdNumber: employee.nationalIdNumber }))
  const [sql, values] = mock.execute.mock.calls.find(([sql]) => String(sql).startsWith('INSERT INTO employees'))!
  const columns = String(sql).split('employees(')[1].split(') VALUES')[0].split(',')
  expect(values[columns.indexOf('identity_uid')]).toBe(oldUid)
  expect(values[columns.indexOf('previous_employee_id')]).toBe(1)
  expect(values[columns.indexOf('employee_status_id')]).toBe(3)
  expect(values[columns.indexOf('photo_file_id')]).toBeNull()
  expect(values[columns.indexOf('full_name')]).toBe(employee.fullName)
  expect(values[columns.indexOf('nickname')]).toBe('Synthetic employee [5]')
  expect(mock.execute.mock.calls.map(([sql]) => sql)).toEqual([expect.stringContaining('INSERT INTO employees'), expect.stringContaining('INSERT INTO employee_employment_histories')])
  expect(conn.commit).toHaveBeenCalledOnce()
  expect(conn.release).toHaveBeenCalledOnce()
})

it.each(['ACTIVE', 'INACTIVE', 'LEAVE'])('rejects %s source', async employeeStatus => {
  periods[0].employeeStatus = employeeStatus
  expect((await request()).status).toBe(409)
  expect(mock.execute).not.toHaveBeenCalled()
  expect(conn.rollback).toHaveBeenCalledOnce()
})
it('rejects repeated submission and an onboarding sibling without creating another number', async () => {
  periods.push({ id: 2, uid: newUid, previousEmployeeId: 1, employeeStatus: 'INACTIVE', resignDate: null, site: 'JEPARA' })
  expect((await request()).status).toBe(409)
  expect(mock.reserve).not.toHaveBeenCalled()
})
it.each([null, '2026-12-07'])('rejects missing or overlapping resign date %s', async resignDate => {
  periods[0].resignDate = resignDate
  expect([409, 422]).toContain((await request()).status)
  expect(mock.execute).not.toHaveBeenCalled()
})
it.each(['contract', 'mutation', 'status'])('rejects open historical %s', async kind => {
  if (kind === 'contract') contracts.push({ id: 5 })
  if (kind === 'mutation') mutations.push({ id: 5 })
  if (kind === 'status') statuses.push({ id: 5 })
  expect((await request()).status).toBe(409)
  expect(mock.execute).not.toHaveBeenCalled()
})
it('checks source site access before obtaining a transaction', async () => {
  sourceSite = 'KLATEN'
  expect((await request()).status).toBe(403)
  expect(mock.getConnection).not.toHaveBeenCalled()
})
it('requires confirmation and inactive registration', async () => {
  expect((await request({ employee, confirmation: 'wrong' })).status).toBe(422)
  expect((await request({ employee: { ...employee, employeeStatus: 'ACTIVE' }, confirmation: 'TEST-OLD' })).status).toBe(422)
  expect(mock.execute).not.toHaveBeenCalled()
})
it('rolls back if identity is owned by someone else', async () => {
  mock.claim.mockRejectedValueOnce(Object.assign(new Error('conflict'), { code: 'ER_DUP_ENTRY' }))
  expect((await request()).status).toBe(409)
  expect(conn.commit).not.toHaveBeenCalled()
  expect(conn.rollback).toHaveBeenCalledOnce()
})

it.each(['JEPARA', 'KLATEN'])('only exposes linked periods inside allowed site scope (%s)', async site => {
  mock.query.mockResolvedValueOnce([[{ uid: oldUid, site: 'JEPARA', employeeNumber: 'TEST-OLD' }]])
    .mockResolvedValueOnce([[{ previousEmployeeUid: newUid, previousEmployeeNumber: 'TEST-PREVIOUS', previousSite: site, nextEmployeeUid: newUid, nextEmployeeNumber: 'TEST-NEW', nextSite: site }]])
  const result = await request(undefined, 'GET')
  expect(result.status).toBe(200)
  expect(result.body.previousEmployeeUid).toBe(site === 'JEPARA' ? newUid : null)
  expect(result.body.nextEmployeeUid).toBe(site === 'JEPARA' ? newUid : null)
  expect(result.body).not.toHaveProperty('previousSite')
  expect(result.body).not.toHaveProperty('identityUid')
})
it('rolls back employee creation when fresh employment history cannot be saved', async () => {
  mock.execute.mockImplementation(async (sql: string) => {
    if (sql.includes('INSERT INTO employee_employment_histories')) throw new Error('synthetic failure')
    return [{ affectedRows: 1 }]
  })
  expect((await request()).status).toBe(500)
  expect(conn.rollback).toHaveBeenCalledOnce()
  expect(conn.commit).not.toHaveBeenCalled()
})
