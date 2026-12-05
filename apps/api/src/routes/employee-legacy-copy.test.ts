import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, expect, it, vi } from 'vitest'
import { employeeLegacyCopyRouter } from './employee-legacy-copy.js'
import { errorHandler } from '../lib/errors.js'

const db = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('../db.js', () => ({ pool: db }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://example.invalid/files/' } }))
vi.mock('../middleware/authenticate.js', () => ({ requirePermission: () => (_req: unknown, res: express.Response, next: () => void) => {
  if (res.locals.auth.permissions.includes('employees.view')) next()
  else res.status(403).json({ message: 'Akses ditolak.' })
} }))
const uid = (id: number) => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`
async function request(body: unknown, permissions = ['employees.view'], siteAccess = ['JEPARA']) {
  const app = express(); app.use(express.json())
  app.use((_req, res, next) => { res.locals.auth = { roles: ['HR'], permissions, siteAccess }; next() })
  app.use(employeeLegacyCopyRouter); app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise<void>((resolve) => { if (server.listening) resolve(); else server.once('listening', resolve) })
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/legacy-copy`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() as { items: Array<Record<string, unknown>> } }
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
}
beforeEach(() => vi.resetAllMocks())
it('requires view permission and site access without querying personal data', async () => {
  expect((await request({ employeeUids: [uid(1)] }, [])).status).toBe(403)
  expect((await request({ employeeUids: [uid(1)] }, ['employees.view'], [])).status).toBe(403)
  expect(db.query).not.toHaveBeenCalled()
})
it('validates unique public UIDs and the 500 row limit', async () => {
  for (const employeeUids of [[], [uid(1), uid(1)], ['internal-1'], Array(501).fill(uid(1))])
    expect((await request({ employeeUids })).status).toBe(422)
  expect(db.query).not.toHaveBeenCalled()
})
it('returns selected order, current document URLs, no storage paths, and no-store response', async () => {
  db.query.mockResolvedValue([[{ uid: uid(1), fullName: 'Dummy A', ktpExternalUrl: 'https://drive.google.com/open?id=synthetic_file_123', kkPath: 'synthetic/kk.png' }, { uid: uid(2), fullName: 'Dummy B' }]])
  const result = await request({ employeeUids: [uid(2), uid(1)] })
  expect(result.status).toBe(200); expect(result.cache).toBe('no-store')
  expect(result.body.items.map(row => row.uid)).toEqual([uid(2), uid(1)])
  expect(result.body.items[1]).toEqual({ uid: uid(1), fullName: 'Dummy A', ktpUrl: 'https://drive.google.com/file/d/synthetic_file_123/view', kkUrl: 'https://example.invalid/files/synthetic/kk.png' })
  const [sql, parameters] = db.query.mock.calls[0]
  expect(sql).toContain("d.status='ACTIVE'"); expect(sql).toContain('s.code IN (?)')
  expect(parameters).toEqual([uid(2), uid(1), 'JEPARA'])
})
it('rejects the whole selection if a record is missing or out of scope', async () => {
  db.query.mockResolvedValue([[{ uid: uid(1) }]])
  const result = await request({ employeeUids: [uid(1), uid(2)] })
  expect(result.status).toBe(403)
  expect(result.body).not.toHaveProperty('items')
})
