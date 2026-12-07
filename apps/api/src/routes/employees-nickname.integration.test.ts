import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, expect, it, vi } from 'vitest'
import { errorHandler } from '../lib/errors.js'

const db = vi.hoisted(() => ({ query: vi.fn(), getConnection: vi.fn() }))
vi.mock('../db.js', () => ({ pool: db }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://example.invalid' } }))
vi.mock('../lib/audit.js', () => ({ writeAudit: vi.fn() }))
vi.mock('../lib/employee-identity.js', () => ({ claimEmployeeIdentityKeys: vi.fn() }))
vi.mock('../lib/employee-number.js', () => ({
  reserveEmployeeNumber: vi.fn(async () => 'TEST-NEW'),
  EmployeeNumberSequenceExhaustedError: class extends Error {},
}))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.locals.auth = { id: 1, roles: ['HR'], permissions: ['employees.manage'], siteAccess: ['JEPARA'] }
    next()
  },
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}))
import { employeesRouter } from './employees.js'

const moduleUid = '11111111-1111-4111-8111-111111111111'
const input = { fullName: 'Nama Fiktif', nickname: 'Manual diabaikan', employeeType: 'BORONGAN',
  employeeStatus: 'INACTIVE', site: 'JEPARA', joinDate: '2026-12-07', gender: 'FEMALE',
  educationLevel: 'PRIMARY', productionModuleSectionUid: moduleUid }
let existing: Array<{ fullName: string; nickname?: string }>
const conn = { query: vi.fn(), execute: vi.fn(), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() }

beforeEach(() => {
  vi.resetAllMocks()
  existing = [{ fullName: 'NAMA FIKTIF [2]' }]
  db.getConnection.mockResolvedValue(conn)
  db.query.mockImplementation(async (sql: string) => {
    if (sql.includes('employee_number_prefix')) return [[{ siteId: 1, typeId: 2, statusId: 3, employeeNumberPrefix: 'TST' }]]
    if (sql.includes('FROM production_module_sections')) return [[{ id: 4 }]]
    if (sql.includes('SELECT s.code site,')) return [[{ site: 'JEPARA', department: 'Produksi', position: 'Operator', productionModuleSectionUid: moduleUid }]]
    return [[]]
  })
  conn.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT full_name fullName,nickname')) return [structuredClone(existing)]
    return [[{ id: 1 }]]
  })
  conn.execute.mockImplementation(async (sql: string, values: unknown[]) => {
    expect(sql.match(/\?/g)?.length).toBe(values.length)
    if (sql.startsWith('INSERT INTO employees(')) {
      const columns = sql.split('employees(')[1].split(') VALUES')[0].split(',')
      existing.push({ fullName: String(values[columns.indexOf('full_name')]), nickname: String(values[columns.indexOf('nickname')]) })
    }
    return [{ affectedRows: 1 }]
  })
})

async function request(path: string, body: unknown) {
  const app = express(); app.use(express.json()); app.use('/employees', employeesRouter); app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/employees${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    return response.status
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
}

it('registration generates nickname server-side and preserves full name and existing rows', async () => {
  expect(await request('', input)).toBe(201)
  expect(existing).toEqual([{ fullName: 'NAMA FIKTIF [2]' }, { fullName: 'Nama Fiktif', nickname: 'Nama Fiktif [3]' }])
  expect(conn.commit).toHaveBeenCalledOnce()
})

it('import generates consecutive nicknames for duplicates inside the same batch', async () => {
  const { employeeStatus: _status, productionModuleSectionUid: _module, ...row } = input
  const importRow = { ...row, departmentCode: 'PRD', positionCode: 'OPR', productionModuleCode: 'A', productionSectionCode: 'LINTING' }
  expect(await request('/import', { items: [importRow, { ...importRow }] })).toBe(201)
  expect(existing.slice(1)).toEqual([
    { fullName: 'Nama Fiktif', nickname: 'Nama Fiktif [3]' },
    { fullName: 'Nama Fiktif', nickname: 'Nama Fiktif [4]' },
  ])
  expect(conn.commit).toHaveBeenCalledOnce()
})

it('rolls back creation when generated nickname cannot fit the existing schema', async () => {
  expect(await request('', { ...input, fullName: 'A'.repeat(101) })).toBe(422)
  expect(conn.execute).not.toHaveBeenCalled()
  expect(conn.commit).not.toHaveBeenCalled()
  expect(conn.rollback).toHaveBeenCalledOnce()
})
