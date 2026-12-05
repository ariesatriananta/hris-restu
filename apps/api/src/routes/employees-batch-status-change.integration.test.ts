import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { employeesRouter } from './employees.js'
import { errorHandler } from '../lib/errors.js'

const service = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('../lib/batch-contract-status-change.js', async (original) => ({
  ...await original<typeof import('../lib/batch-contract-status-change.js')>(),
  batchContractStatusChange: service.run,
}))
vi.mock('../db.js', () => ({ pool: { query: vi.fn(), execute: vi.fn() } }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://example.invalid' } }))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (_req: unknown, _res: unknown, next: () => void) => next(),
  requirePermission: (permission: string) => (_req: unknown, res: express.Response, next: (error?: unknown) => void) => {
    if (res.locals.auth.permissions.includes(permission)) next()
    else res.status(403).json({ message: 'Akses ditolak.' })
  },
}))

const row = { contractUid: '00000000-0000-4000-8000-000000000001', action: 'RESIGN', effectiveDate: '2026-12-05', reason: 'Demo sintetis' }
async function request(path: string, body: unknown, permission = true) {
  const app = express(); app.use(express.json())
  app.use((_req, res, next) => {
    res.locals.auth = { id: 1, roles: ['HR'], siteAccess: ['JEPARA'], permissions: permission ? ['employees.manage'] : [] }; next()
  })
  app.use('/employees', employeesRouter); app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise<void>((resolve) => { if (server.listening) resolve(); else server.once('listening', resolve) })
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/employees/contracts/batch/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() as Record<string, unknown> }
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())) }
}

describe('batch status-change HTTP contract', () => {
  beforeEach(() => { vi.resetAllMocks(); service.run.mockResolvedValue({ processed: [] }) })
  it.each(['status-change-preview', 'status-change'])('requires employees.manage for %s', async (path) => {
    expect((await request(path, { items: [row] }, false)).status).toBe(403)
    expect(service.run).not.toHaveBeenCalled()
  })
  it.each(['status-change-preview', 'status-change'])('validates max50 and nonblank per-row reasons on %s', async (path) => {
    expect((await request(path, { items: [{ ...row, reason: ' ' }] })).status).toBe(422)
    expect((await request(path, { items: Array(51).fill(row) })).status).toBe(422)
    expect(service.run).not.toHaveBeenCalled()
  })
  it('sends normalized rows and authenticated actor to preview', async () => {
    service.run.mockResolvedValue({ canSubmit: true, items: [{ ...row, valid: true, mode: 'IMMEDIATE' }] })
    const response = await request('status-change-preview', { items: [{ ...row, reason: '  Demo sintetis  ' }] })
    expect(response.status).toBe(200); expect(response.body.canSubmit).toBe(true)
    expect(service.run).toHaveBeenCalledWith([row], expect.objectContaining({ id: 1 }), true)
  })
  it('executes without trusting a client preview result', async () => {
    expect((await request('status-change', { items: [row], canSubmit: true })).status).toBe(422)
    expect((await request('status-change', { items: [row] })).status).toBe(200)
    expect(service.run).toHaveBeenCalledWith([row], expect.objectContaining({ id: 1 }), false)
  })
})
