// Disposable localhost integration rehearsal. Never reads .env or accepts a DB URL.
// Run: node --import=./apps/api/node_modules/tsx/dist/loader.mjs scripts/test-employee-legacy-copy.mjs
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
const require = createRequire(new URL('../apps/api/package.json', import.meta.url))
const mysql = require('mysql2/promise')
const express = require('express')
const database = `hris_legacy_copy_scratch_${process.pid}`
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
  stage = 'copy-selected-documents'
  const a = await seedEmployee('A'), b = await seedEmployee('B'), outside = await seedEmployee('OUTSIDE')
  await admin.query("UPDATE employees SET national_id_number='0000000000000001',family_card_number='0000000000000002',city='Semarang',birth_place='Demak',birth_date='2000-02-03' WHERE id=?", [a.id])
  await admin.query("UPDATE employees SET current_site_id=(SELECT id FROM sites WHERE code='KLATEN') WHERE id=?", [outside.id])
  for (const [type, status, file] of [['KTP','ACTIVE','synthetic_ktp_old'],['KTP','ACTIVE','synthetic_ktp_new'],['KTP','REVOKED','synthetic_revoked'],['KK','ACTIVE','synthetic_kk_file']])
    await admin.query(`INSERT INTO employee_documents(uid,employee_id,document_type,name,external_url,status)
      VALUES(UUID(),?,?,'Synthetic document',?,?)`, [a.id,type,`https://drive.google.com/file/d/${file}/view`,status])
  const response = await request('/legacy-copy', { employeeUids: [b.uid,a.uid] })
  assert.equal(response.status,200,JSON.stringify(response.body))
  assert.deepEqual(response.body.items.map(row => row.uid),[b.uid,a.uid])
  assert.equal(response.body.items[1].nationalIdNumber,'0000000000000001')
  assert.equal(response.body.items[1].birthDate,'2000-02-03')
  assert.equal(response.body.items[1].ktpUrl,'https://drive.google.com/file/d/synthetic_ktp_new/view')
  assert.equal(response.body.items[1].kkUrl,'https://drive.google.com/file/d/synthetic_kk_file/view')
  assert.equal(response.body.items[0].ktpUrl,'')
  assert.equal((await request('/legacy-copy', { employeeUids: [a.uid,outside.uid] })).status,403)
  console.log(JSON.stringify({ result:'PASS_EMPLOYEE_LEGACY_COPY', selectedOrder:true, stringIdentifiers:true, latestActiveDocuments:true, siteGuard:true, productionUntouched:true }))
} catch (error) {
  console.error(`FAIL_EMPLOYEE_LEGACY_COPY stage=${stage}: ${error.message}`)
  process.exitCode = 1
} finally {
  globalThis.Date = NativeDate
  if (server) await new Promise(resolve => server.close(resolve))
  if (pool) await pool.end()
  await admin.query(`DROP DATABASE IF EXISTS ${database}`)
  await admin.end()
}
