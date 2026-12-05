import express from 'express'
import ExcelJS from 'exceljs'
import type { AddressInfo } from 'node:net'
import { beforeEach, expect, it, vi } from 'vitest'
import { employeeExportRouter } from './employee-export.js'
import { errorHandler } from '../lib/errors.js'
import { buildEmployeeWorkbook, EMPLOYEE_EXPORT_MAX_ROWS } from '../lib/employee-export.js'

const db = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('../db.js', () => ({ pool: db }))
vi.mock('../config.js', () => ({ env: { R2_PUBLIC_BASE_URL: 'https://example.invalid/files' } }))
vi.mock('../middleware/authenticate.js', () => ({ requirePermission: () => (_req: unknown, res: express.Response, next: () => void) => {
  if (res.locals.auth.permissions.includes('employees.view')) next()
  else res.status(403).json({ message: 'Akses ditolak.' })
} }))
async function request(query = '', permissions = ['employees.view'], roles = ['HR'], siteAccess = ['JEPARA']) {
  const app = express()
  app.use((_req, res, next) => { res.locals.auth = { name: 'Synthetic HR', permissions, roles, siteAccess }; next() })
  app.use(employeeExportRouter); app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise<void>(resolve => { if (server.listening) resolve(); else server.once('listening', resolve) })
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/export.xlsx${query}`)
    return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) }
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
}
beforeEach(() => vi.resetAllMocks())
it('exports Pocokan labels and factory with the same site-scoped filter as the list', async () => {
  db.query.mockResolvedValue([[{ fullName: 'Synthetic employee', isPocokan: 1, originFactory: 'Synthetic factory' }]])
  const response = await request('?isPocokan=true')
  expect(response.status).toBe(200)
  expect(db.query.mock.calls[0][0]).toContain('e.is_pocokan=?')
  expect(db.query.mock.calls[0][1]).toEqual(['JEPARA', 1, EMPLOYEE_EXPORT_MAX_ROWS + 1])
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(response.bytes.buffer.slice(response.bytes.byteOffset, response.bytes.byteOffset + response.bytes.byteLength) as ArrayBuffer)
  const sheet = workbook.getWorksheet('Data Karyawan')!
  const headers = sheet.getRow(1).values as string[]
  expect(sheet.getRow(2).getCell(headers.indexOf('Karyawan Pocokan')).value).toBe('Ya')
  expect(sheet.getRow(2).getCell(headers.indexOf('Asal Pabrik')).value).toBe('Synthetic factory')
})
it('requires employee view permission and site access before querying personal data', async () => {
  expect((await request('', [])).status).toBe(403)
  expect((await request('', ['employees.view'], ['HR'], [])).status).toBe(403)
  expect(db.query).not.toHaveBeenCalled()
})
it('exports real XLSX for all filtered pages with site scope and one latest noncancelled contract', async () => {
  db.query.mockResolvedValue([[{ fullName: 'Synthetic A', nationalIdNumber: '0000000000000001', familyCardNumber: '0000000000000002',
    bankAccountNumber: '000123', bpjsHealthNumber: '000456', taxNumber: '000789', birthDate: '2000-02-03',
    employeeStatus: 'ACTIVE', educationLevel: 'PRIMARY', notes: '=1+1', ktpExternalUrl: 'https://drive.google.com/open?id=synthetic_file_123' }]])
  const response = await request('?query=Dummy&site=JEPARA&employeeType=BORONGAN&employeeStatus=ACTIVE&productionModule=mod-a&productionSection=section-a&page=9&pageSize=1')
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('spreadsheetml')
  expect(response.headers.get('cache-control')).toBe('no-store')
  const [sql, params] = db.query.mock.calls[0]
  expect(sql).toContain("ec.status<>'CANCELLED'")
  expect(sql).toContain('ORDER BY ec.start_date DESC,ec.id DESC LIMIT 1')
  expect(sql).not.toContain('OFFSET')
  expect(params).toEqual(['JEPARA', '%Dummy%', '%Dummy%', '%Dummy%', 'JEPARA', 'BORONGAN', 'ACTIVE', 'mod-a', 'section-a', EMPLOYEE_EXPORT_MAX_ROWS + 1])
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(response.bytes.buffer.slice(response.bytes.byteOffset, response.bytes.byteOffset + response.bytes.byteLength) as ArrayBuffer)
  const sheet = workbook.getWorksheet('Data Karyawan')!
  const headers = sheet.getRow(1).values as string[]
  const cell = (header: string) => sheet.getRow(2).getCell(headers.indexOf(header))
  expect(sheet.rowCount).toBe(2)
  for (const [header, value] of [['NIK', '0000000000000001'], ['Nomor KK', '0000000000000002'], ['Nomor Rekening', '000123'], ['Nomor BPJS Kesehatan', '000456'], ['NPWP', '000789']]) {
    expect(cell(header).value).toBe(value); expect(cell(header).numFmt).toBe('@')
  }
  expect(cell('Tanggal Lahir').value).toEqual(new Date('2000-02-03T00:00:00Z'))
  expect(cell('Tanggal Lahir').numFmt).toBe('dd/mm/yyyy')
  expect(cell('Status Karyawan').value).toBe('Aktif')
  expect(cell('Pendidikan Terakhir').value).toBe('Tamat SD/Sederajat')
  expect(cell('Catatan Operasional').value).toBe("'=1+1")
  expect(cell('Tautan Foto KTP').value).toContain('synthetic_file_123')
  expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
  expect(workbook.getWorksheet('Info Export')).toBeDefined()
})
it('keeps unknown data blank and never exports legacy source metadata as notes', () => {
  const workbook = buildEmployeeWorkbook([{ fullName: 'Dummy', notes: JSON.stringify({ legacyImport: { raw: { secret: 'synthetic_source' } }, operationalNotes: 'Catatan HR' }) }], {}, 'Synthetic HR')
  const sheet = workbook.getWorksheet('Data Karyawan')!
  const headers = sheet.getRow(1).values as string[]
  expect(sheet.getRow(2).getCell(headers.indexOf('Tanggal Lahir')).value).toBeNull()
  expect(sheet.getRow(2).getCell(headers.indexOf('Catatan Operasional')).value).toBe('Catatan HR')
  expect(JSON.stringify(sheet.getRow(2).values)).not.toContain('synthetic_source')
})
it('rejects over-limit results rather than silently truncating and supports header-only empty export', async () => {
  db.query.mockResolvedValueOnce([Array(EMPLOYEE_EXPORT_MAX_ROWS + 1).fill({})])
  expect((await request()).status).toBe(422)
  db.query.mockResolvedValueOnce([[]])
  const response = await request()
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(response.bytes.buffer.slice(response.bytes.byteOffset, response.bytes.byteOffset + response.bytes.byteLength) as ArrayBuffer)
  expect(workbook.getWorksheet('Data Karyawan')!.rowCount).toBe(1)
})
