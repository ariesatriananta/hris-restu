import express from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Server } from 'node:http'
const mocks = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn(), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), audit: vi.fn() }))
vi.mock('../db.js', () => ({ pool: { getConnection: async () => mocks, query: mocks.query } }))
vi.mock('../lib/audit.js', () => ({ writeAudit: mocks.audit }))
vi.mock('../middleware/authenticate.js', () => ({ requirePermission: () => (_req: unknown, _res: unknown, next: () => void) => next() }))
import { employeeSiteAssistancesRouter } from './employee-site-assistances.js'
import { errorHandler } from '../lib/errors.js'
let server: Server
let base: string
let sites = ['SEMARANG', 'JEPARA']
let employeeType = 'BORONGAN'
let conflict = ''
const uid = '11111111-1111-4111-8111-111111111111'
const payload = { employeeUids: [uid], hostSiteUid: uid, shiftUid: uid, productionModuleSectionUid: uid, productionJobUid: uid, effectiveFrom: '2026-12-04' }
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use((_req, res, next) => { res.locals.auth = { id: 1, roles: [], permissions: ['employees.manage'], siteAccess: sites }; next() }); app.use(employeeSiteAssistancesRouter); app.use(errorHandler)
  server = app.listen(0)
  await new Promise<void>(resolve => server.once('listening', resolve))
  const address = server.address(); base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
})
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())))
beforeEach(() => {
  vi.clearAllMocks(); sites = ['SEMARANG', 'JEPARA']; employeeType = 'BORONGAN'; conflict = ''
  mocks.execute.mockResolvedValue([{ insertId: 3 }])
  mocks.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT s.id siteId')) return [[{ siteId: 2, code: 'JEPARA', shiftId: 2, moduleSectionId: 2, jobId: 2 }]]
    if (sql.includes('FROM production_job_rates')) return [conflict === 'rate' ? [] : [{ id: 2 }]]
    if (sql.includes('homeSiteId')) return [[{ id: 1, homeSiteId: 1, homeSite: 'SEMARANG' }]]
    if (sql.includes('t.code employeeType')) return [[{ id: 1, employeeType }]]
    if (sql.includes('SELECT id FROM employee_employment_histories')) return [[{ id: 1 }, ...(conflict === 'historyOverlap' ? [{ id: 2 }] : [])]]
    if (sql.includes('SELECT uid FROM employee_site_assistances')) return [conflict === 'overlap' ? [{ uid }] : []]
    if (sql.includes("SELECT 'attendance'")) return [conflict === 'fact' ? [{ kind: 'attendance' }] : []]
    if (sql.includes('SELECT e.id FROM employees e JOIN employee_site_assistances')) return [[{ id: 1 }]]
    if (sql.includes('SELECT a.*,DATE_FORMAT')) return [[{ id: 3, employee_id: 1, host_site_id: 2, status: 'ACTIVE', homeSite: 'SEMARANG', hostSite: 'JEPARA', startDate: '2026-12-04', endDate: null }]]
    if (sql.includes('DATE_ADD')) return [[{ nextDate: '2026-12-07' }]]
    return [[]]
  })
})
const post = (body = payload) => fetch(`${base}/site-assistances`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
describe('perbantuan lifecycle API', () => {
  it('creates an open-ended assignment without changing employee master/history', async () => {
    expect((await post()).status).toBe(201)
    expect(mocks.commit).toHaveBeenCalledOnce()
    expect(mocks.execute.mock.calls[0][0]).toContain('INSERT INTO employee_site_assistances')
    expect(mocks.execute.mock.calls[0][1][8]).toBeNull()
    expect(mocks.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE employees'))).toBe(false)
  })
  it('requires both site permissions', async () => { sites = ['JEPARA']; expect((await post()).status).toBe(403); expect(mocks.execute).not.toHaveBeenCalled() })
  it('rejects a partially overlapping history even when another history covers the complete range', async () => {
    conflict = 'historyOverlap'
    const response = await post()
    expect(response.status).toBe(409)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.commit).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })
  it('rejects a destination job without an effective tariff', async () => { conflict = 'rate'; expect((await post()).status).toBe(422); expect(mocks.execute).not.toHaveBeenCalled() })
  it.each(['overlap', 'fact'])('rolls back on %s conflict', async kind => { conflict = kind; expect((await post()).status).toBe(409); expect(mocks.rollback).toHaveBeenCalledOnce(); expect(mocks.execute).not.toHaveBeenCalled() })
  it('rolls back the whole batch when a later employee conflicts', async () => {
    mocks.execute.mockImplementation(async () => { conflict = 'overlap'; return [{ insertId: 3 }] })
    const response = await post({ ...payload, employeeUids: [uid, '22222222-2222-4222-8222-222222222222'] })
    expect(response.status).toBe(409)
    expect(mocks.execute).toHaveBeenCalledOnce()
    expect(mocks.commit).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })
  it('requires explicit host daily wage for Training', async () => { employeeType = 'TRAINING'; expect((await post()).status).toBe(422); expect((await post({ ...payload, trainingDailyRate: 80000 } as typeof payload)).status).toBe(201) })
  it('rejects duplicate employees and invalid end dates', async () => {
    expect((await post({ ...payload, employeeUids: [uid, uid] })).status).toBe(422)
    expect((await post({ ...payload, effectiveTo: '2026-12-03' } as typeof payload)).status).toBe(422)
  })
  it('ends an open assignment using its inclusive final working day', async () => {
    const response = await fetch(`${base}/site-assistances/${uid}/end`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ effectiveTo: '2026-12-06' }) })
    expect(response.status).toBe(200)
    expect(mocks.execute.mock.calls[0][1]).toEqual(['2026-12-06', 1, 3])
  })
  it('does not end before already-recorded host facts', async () => {
    conflict = 'fact'
    const response = await fetch(`${base}/site-assistances/${uid}/end`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ effectiveTo: '2026-12-06' }) })
    expect(response.status).toBe(409); expect(mocks.execute).not.toHaveBeenCalled()
  })
})
