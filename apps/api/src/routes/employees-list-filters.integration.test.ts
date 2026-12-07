import express from 'express'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { errorHandler } from '../lib/errors.js'
import type { AuthContext } from '../middleware/authenticate.js'

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  auth: {
    id: 7, uid: 'hr-user', name: 'HR', email: null,
    roles: ['HR_OFFICER'], permissions: ['employees.view'], siteAccess: ['JEPARA'],
  } as AuthContext,
}))
vi.mock('../db.js', () => ({ pool: { query: mocks.query } }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://files.example.test' } }))
vi.mock('../lib/audit.js', () => ({ writeAudit: vi.fn() }))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.locals.auth = mocks.auth
    next()
  },
  requirePermission: (permission: string) => (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!mocks.auth.roles.includes('SUPER_ADMIN') && !mocks.auth.permissions.includes(permission)) {
      res.status(403).json({ message: 'Izin ditolak.' })
      return
    }
    next()
  },
}))
import { employeesRouter } from './employees.js'

async function request(query: string) {
  const app = express()
  app.use('/api/employees', employeesRouter)
  app.use(errorHandler)
  const server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  try {
    return await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/employees?${query}`)
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

describe('Employee list production filters', () => {
  beforeEach(() => {
    mocks.query.mockReset()
    mocks.auth.roles = ['HR_OFFICER']
    mocks.auth.permissions = ['employees.view']
    mocks.auth.siteAccess = ['JEPARA']
  })

  it('searches both the official name and the generated nickname', async () => {
    mocks.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]])
    expect((await request('query=Nama%20%5B2%5D')).status).toBe(200)
    for (const [sql, parameters] of mocks.query.mock.calls) {
      expect(sql).toContain('e.nickname LIKE ?')
      expect(parameters.slice(0, 4)).toEqual(Array(4).fill('%Nama [2]%'))
    }
  })

  it('uses the same Pocokan filter for count and page, preserving site access', async () => {
    mocks.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]])
    expect((await request('isPocokan=false')).status).toBe(200)
    for (const [sql, parameters] of mocks.query.mock.calls) {
      expect(sql).toContain('e.is_pocokan=?')
      expect(sql).toContain('s.code IN (?)')
      expect(parameters.slice(0, 2)).toEqual([0, 'JEPARA'])
    }
  })

  it('treats both Pocokan options as all and rejects invalid values before querying', async () => {
    mocks.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]])
    expect((await request('isPocokan=true,false')).status).toBe(200)
    expect(mocks.query.mock.calls[0][0]).not.toContain('e.is_pocokan=?')
    mocks.query.mockClear()
    expect((await request('isPocokan=oops')).status).toBe(422)
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('menerapkan UID modul/bagian yang sama ke count dan daftar beserta scope site', async () => {
    mocks.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]])
    const response = await request('site=JEPARA&productionModule=module-a,module-b&productionSection=section-a&page=2&pageSize=50')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ items: [], total: 0, page: 2, pageSize: 50 })
    for (const [sql] of mocks.query.mock.calls) {
      expect(sql).toContain('pm.uid IN (?,?)')
      expect(sql).toContain('ps.uid IN (?)')
      expect(sql).toContain('LEFT JOIN production_module_sections')
      expect(sql).toContain('LEFT JOIN production_modules')
      expect(sql).toContain('LEFT JOIN production_sections')
      expect(sql).toContain('s.code IN (?)')
    }
    expect(mocks.query.mock.calls[0][1]).toEqual(['JEPARA', 'module-a', 'module-b', 'section-a', 'JEPARA'])
    expect(mocks.query.mock.calls[1][1]).toEqual(['JEPARA', 'module-a', 'module-b', 'section-a', 'JEPARA', 50, 50])
  })

  it('filter modul site lain tetap dibatasi site access server', async () => {
    mocks.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]])
    expect((await request('site=KLATEN&productionModule=module-klaten')).status).toBe(200)
    expect(mocks.query.mock.calls[0][1]).toEqual(['KLATEN', 'module-klaten', 'JEPARA'])
  })

  it('tanpa filter tetap memakai LEFT JOIN agar penempatan kosong tidak hilang', async () => {
    mocks.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]])
    expect((await request('')).status).toBe(200)
    expect(mocks.query.mock.calls[0][0]).not.toContain('pm.uid IN')
    expect(mocks.query.mock.calls[0][1]).toEqual(['JEPARA'])
  })

  it('menolak akun tanpa permission sebelum membaca data', async () => {
    mocks.auth.permissions = []
    expect((await request('productionModule=module-a')).status).toBe(403)
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('loads one contract per employee in a page-scoped query: valid active first, then latest noncancelled', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.function('DATE_FORMAT', { varargs: true }, value => value)
      db.exec(`
        CREATE TABLE employees(id INTEGER PRIMARY KEY,uid TEXT);
        CREATE TABLE contract_types(id INTEGER PRIMARY KEY,code TEXT);
        CREATE TABLE employee_contracts(id INTEGER PRIMARY KEY,uid TEXT,employee_id INTEGER,contract_number TEXT,contract_type_id INTEGER,start_date TEXT,end_date TEXT,status TEXT);
        INSERT INTO employees VALUES(1,'employee-a'),(2,'employee-b'),(3,'employee-c'),(4,'outside-page');
        INSERT INTO contract_types VALUES(1,'PKWT');
        INSERT INTO employee_contracts VALUES
          (1,'active',1,'ACTIVE-CONTRACT',1,'2020-01-01','2099-12-31','ACTIVE'),
          (2,'draft',1,'FUTURE-DRAFT',1,'2100-01-01','2100-12-31','DRAFT'),
          (3,'expired',2,'EXPIRED-CONTRACT',1,'2000-01-01','2000-12-31','EXPIRED'),
          (4,'cancelled',2,'CANCELLED-CONTRACT',1,'2101-01-01','2101-12-31','CANCELLED'),
          (5,'outside',4,'OUTSIDE-PAGE',1,'2020-01-01',NULL,'ACTIVE');
      `)
      mocks.query.mockResolvedValueOnce([[{ total: 3 }]])
        .mockResolvedValueOnce([[{ uid: 'employee-a' },{ uid: 'employee-b' },{ uid: 'employee-c' }]])
        .mockImplementationOnce(async (sql: string, params: string[]) => [db.prepare(sql).all(...params)])
        .mockResolvedValueOnce([[]])
      const response = await request('employeeStatus=ACTIVE')
      expect(response.status).toBe(200)
      const result = await response.json() as { items: { uid: string; contractSummary?: { contractNumber: string; contractType: string; startDate: string; endDate: string } }[]; total: number }
      expect(result.total).toBe(3)
      expect(result.items[0].contractSummary).toMatchObject({ contractNumber: 'ACTIVE-CONTRACT',contractType: 'PKWT',startDate: '2020-01-01',endDate: '2099-12-31' })
      expect(result.items[1].contractSummary?.contractNumber).toBe('EXPIRED-CONTRACT')
      expect(result.items[2]).not.toHaveProperty('contractSummary')
      expect(mocks.query).toHaveBeenCalledTimes(4)
      expect(mocks.query.mock.calls[3][0]).toContain('FROM employee_site_assistances a')
      expect(mocks.query.mock.calls[3][1].slice(2)).toEqual(['employee-a','employee-b','employee-c'])
      expect(mocks.query.mock.calls[2][1].slice(2)).toEqual(['employee-a','employee-b','employee-c'])
    } finally { db.close() }
  })
})
