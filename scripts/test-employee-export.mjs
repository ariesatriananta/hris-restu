// Disposable localhost integration rehearsal. Never reads .env or accepts a DB URL.
// Run: node --import=./apps/api/node_modules/tsx/dist/loader.mjs scripts/test-employee-export.mjs
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
const require = createRequire(new URL('../apps/api/package.json', import.meta.url))
const mysql = require('mysql2/promise')
const express = require('express')
const database = `hris_employee_export_scratch_${process.pid}`
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: `mysql://root:hris_scratch_only@127.0.0.1:33479/${database}`,
  JWT_ACCESS_SECRET: 'synthetic-test-secret-0000000000000000',
  CONTRACT_LIFECYCLE_CRON_SECRET: 'synthetic-cron-secret-0000000000000000',
  ATTENDANCE_GO_LIVE_DATE: '2026-01-01', R2_ACCOUNT_ID: 'synthetic', R2_ACCESS_KEY_ID: 'synthetic',
  R2_SECRET_ACCESS_KEY: 'synthetic', R2_BUCKET_NAME: 'synthetic', R2_PUBLIC_BASE_URL: 'https://example.invalid',
})
const admin = await mysql.createConnection({ host: '127.0.0.1', port: 33479, user: 'root',
  password: 'hris_scratch_only', multipleStatements: true, timezone: 'Z', connectTimeout: 3000 })
let pool, server
const NativeDate = Date
let clockDate = '2026-12-05'
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [`${clockDate}T05:00:00Z`])) }
  static now() { return new NativeDate(`${clockDate}T05:00:00Z`).getTime() }
}
let stage = 'schema'
try {
  const schema = await fs.readFile(new URL('../db/HRIS_PT_RESTU_SCHEMA_MYSQL.sql', import.meta.url), 'utf8')
  await admin.query(schema.replaceAll('hris_pt_restu', database))
  ;({ pool } = await import('../apps/api/src/db.ts'))
  const { employeesRouter } = await import('../apps/api/src/routes/employees.ts')
  const { errorHandler } = await import('../apps/api/src/lib/errors.ts')
  const { runContractsReconcile } = await import('../apps/api/src/lib/cron-reconcile.ts')
  // Auth is stubbed ONLY in this disposable test app; permissions and actual route SQL remain real.
  employeesRouter.stack = employeesRouter.stack.filter(layer => layer.handle.name !== 'authenticate')
  const app = express()
  app.use(express.json())
  app.use((_req, res, next) => { res.locals.auth = { id: 1, uid: randomUUID(), name: 'Synthetic HR',
    roles: ['HR'], permissions: ['employees.view'], siteAccess: ['JEPARA'] }; next() })
  app.use('/api/employees', employeesRouter); app.use(errorHandler)
  server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  const request = async (path, body, method = 'POST') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/employees${path}`, {
      method, headers: { 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : undefined }
  }
  const one = async (sql, args = []) => (await admin.query(sql, args))[0][0]
  await admin.query("INSERT INTO users(id,uid,username,password_hash,full_name) VALUES(1,UUID(),'synthetic','unused','Synthetic HR')")
  const site = await one("SELECT id FROM sites WHERE code='JEPARA'")
  const training = await one("SELECT id FROM employee_types WHERE code='TRAINING'")
  const active = await one("SELECT id FROM employee_statuses WHERE code='ACTIVE'")
  async function seedEmployee(label, sourceEnd = '2026-12-06') {
    const uid = randomUUID(), sourceUid = randomUUID()
    await admin.query(`INSERT INTO employees(uid,employee_number,employee_type_id,employee_status_id,current_site_id,full_name,gender,join_date)
      VALUES(?,?,?,?,?,?,'MALE','2026-01-01')`, [uid, `SYNTH-${label}`, training.id, active.id, site.id, `Synthetic ${label}`])
    const employee = await one('SELECT id FROM employees WHERE uid=?', [uid])
    await admin.query(`INSERT INTO employee_employment_histories(uid,employee_id,site_id,employee_type_id,employee_status_id,effective_from,change_type)
      VALUES(UUID(),?,?,?,?,'2026-01-01','INITIAL')`, [employee.id, site.id, training.id, active.id])
    await admin.query(`INSERT INTO employee_contracts(uid,employee_id,contract_number,contract_type_id,sequence_number,start_date,end_date,status)
      SELECT ?,?,?,id,1,'2026-01-01',?,'ACTIVE' FROM contract_types WHERE code='TRAINING'`, [sourceUid, employee.id, `TRAINING-SYNTH-${label}`, sourceEnd])
    return { uid, id: employee.id, sourceUid }
  }
  stage = 'export-all-pages'
  const employees = []
  for (let index=0; index<51; index++) employees.push(await seedEmployee(`EXPORT-${index}`))
  const first = employees[0]
  const outside = await seedEmployee('OUTSIDE')
  await admin.query("UPDATE employees SET current_site_id=(SELECT id FROM sites WHERE code='KLATEN') WHERE id=?", [outside.id])
  await admin.query("UPDATE employees SET national_id_number='0000000000000001',bank_account_number='000123',birth_date='2000-02-03' WHERE id=?", [first.id])
  for (const [seq, start, status] of [[2,'2027-01-01','DRAFT'],[3,'2028-01-01','CANCELLED']])
    await admin.query(`INSERT INTO employee_contracts(uid,employee_id,contract_number,contract_type_id,sequence_number,start_date,end_date,status)
      SELECT UUID(),?,?,id,?,?,? ,? FROM contract_types WHERE code='TRAINING'`, [first.id, `SYNTH-${status}`,seq,start,`${start.slice(0,4)}-12-31`,status])
  const ExcelJS = require('exceljs')
  async function download(query) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/employees/export.xlsx${query}`)
    assert.equal(response.status,200)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
    return workbook
  }
  const workbook = await download('?site=JEPARA&employeeStatus=ACTIVE&page=2&pageSize=1')
  const sheet = workbook.getWorksheet('Data Karyawan')
  assert.equal(sheet.rowCount,52)
  const headers = sheet.getRow(1).values
  const nameColumn = headers.indexOf('Nama Lengkap')
  const row = sheet.getRows(2,51).find(row => row.getCell(nameColumn).value==='Synthetic EXPORT-0')
  assert.equal(row.getCell(headers.indexOf('NIK')).value,'0000000000000001')
  assert.equal(row.getCell(headers.indexOf('Nomor Rekening')).value,'000123')
  assert.equal(row.getCell(headers.indexOf('Nomor Kontrak Terakhir')).value,'SYNTH-DRAFT')
  assert.equal(row.getCell(headers.indexOf('Status Kontrak Terakhir')).value,'Draft')
  assert.equal((await download('?site=KLATEN')).getWorksheet('Data Karyawan').rowCount,1)
  assert.equal((await download('?query=SYNTH-EXPORT-0')).getWorksheet('Data Karyawan').rowCount,2)
  assert.equal((await download('?employeeStatus=RESIGNED')).getWorksheet('Data Karyawan').rowCount,1)
  console.log(JSON.stringify({ result:'PASS_EMPLOYEE_EXPORT', allPages:true, noContractDuplicates:true, identifiersPreserved:true, latestNoncancelledContract:true, siteScope:true, searchAndStatusFilters:true, productionUntouched:true }))
} catch (error) {
  console.error(`FAIL_EMPLOYEE_EXPORT stage=${stage}: ${error.message}`)
  process.exitCode = 1
} finally {
  globalThis.Date = NativeDate
  if (server) await new Promise(resolve => server.close(resolve))
  if (pool) await pool.end()
  await admin.query(`DROP DATABASE IF EXISTS ${database}`)
  await admin.end()
}
