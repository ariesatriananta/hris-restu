// Disposable localhost integration rehearsal. Never reads .env or accepts a DB URL.
// Run: node --import=./apps/api/node_modules/tsx/dist/loader.mjs scripts/test-batch-employee-exit.mjs
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
const require = createRequire(new URL('../apps/api/package.json', import.meta.url))
const mysql = require('mysql2/promise')
const express = require('express')
const database = `hris_batch_exit_scratch_${process.pid}`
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
    roles: ['SUPER_ADMIN'], permissions: ['employees.manage', 'employees.view'], siteAccess: [] }; next() })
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
  const item = (employee, action = 'RESIGN', effectiveDate = '2026-12-05') => ({ contractUid: employee.sourceUid, action, effectiveDate, reason: 'Synthetic batch exit' })
  const preview = items => request('/contracts/batch/status-change-preview', { items })
  const execute = items => request('/contracts/batch/status-change', { items })
  const snapshot = async () => {
    const result = {}
    for (const table of ['employee_employment_histories', 'employee_contract_lifecycle_events', 'audit_logs', 'scheduled_employee_status_changes'])
      result[table] = (await one(`SELECT COUNT(*) n FROM ${table}`)).n
    return result
  }
  const status = async employee => (await one(`SELECT es.code status FROM employees e JOIN employee_statuses es ON es.id=e.employee_status_id WHERE e.id=?`, [employee.id])).status
  stage = 'preview-rollback'
  const immediate = await seedEmployee('IMMEDIATE', '2026-12-31')
  const future = await seedEmployee('FUTURE', '2026-12-31')
  const items = [item(immediate), item(future, 'TERMINATE', '2026-12-07')]
  const before = await snapshot()
  const reviewed = await preview(items)
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body))
  assert.equal(reviewed.body.canSubmit, true, JSON.stringify(reviewed.body))
  assert.deepEqual(await snapshot(), before)
  assert.equal(await status(immediate), 'ACTIVE')
  assert.equal(await status(future), 'ACTIVE')
  stage = 'mixed-execute'
  const saved = await execute(items)
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  assert.deepEqual(saved.body.processed.map(row => row.status), ['APPLIED', 'SCHEDULED'])
  assert.equal(await status(immediate), 'RESIGNED')
  assert.equal(await status(future), 'ACTIVE')
  stage = 'atomic-failure'
  const valid = await seedEmployee('ROLLBACK', '2026-12-31')
  const invalid = await seedEmployee('INVALID', '2026-12-31')
  await admin.query("UPDATE employee_contracts SET status='DRAFT' WHERE uid=?", [invalid.sourceUid])
  const failureBefore = await snapshot()
  const failed = await execute([item(valid), item(invalid)])
  assert.equal(failed.status, 422, JSON.stringify(failed.body))
  assert.equal(await status(valid), 'ACTIVE')
  assert.deepEqual(await snapshot(), failureBefore)
  stage = 'expired-today'
  const expired = await seedEmployee('EXPIRED', '2026-12-04')
  await admin.query("UPDATE employee_contracts SET status='EXPIRED' WHERE uid=?", [expired.sourceUid])
  const futureExpired = await preview([item(expired, 'TERMINATE', '2026-12-07')])
  assert.equal(futureExpired.body.canSubmit, false)
  const closed = await execute([item(expired, 'TERMINATE')])
  assert.equal(closed.status, 200, JSON.stringify(closed.body))
  assert.equal(await status(expired), 'INACTIVE')
  assert.equal((await one('SELECT status FROM employee_contracts WHERE uid=?', [expired.sourceUid])).status, 'EXPIRED')
  stage = 'stale-preview'
  const stale = await seedEmployee('STALE', '2026-12-31')
  const other = await seedEmployee('OTHER', '2026-12-31')
  const staleItems = [item(other), item(stale)]
  assert.equal((await preview(staleItems)).body.canSubmit, true)
  assert.equal((await execute([item(stale, 'TERMINATE', '2026-12-07')])).status, 200)
  const staleBefore = await snapshot()
  assert.equal((await execute(staleItems)).status, 409)
  assert.equal(await status(other), 'ACTIVE')
  assert.deepEqual(await snapshot(), staleBefore)
  stage = 'latest-contract-and-duplicate-employee'
  const older = await seedEmployee('OLDER', '2026-12-31')
  const newerUid = randomUUID()
  await admin.query(`INSERT INTO employee_contracts(uid,employee_id,contract_number,contract_type_id,sequence_number,start_date,end_date,status)
    SELECT ?,?,'SYNTH-NEWER',id,2,'2027-01-01','2027-12-31','DRAFT' FROM contract_types WHERE code='TRAINING'`, [newerUid, older.id])
  const latestBefore = await snapshot()
  assert.equal((await preview([item(older)])).body.canSubmit, false)
  assert.equal((await execute([item(older)])).status, 409)
  assert.equal((await execute([item(older), { ...item(older), contractUid: newerUid }])).status, 422)
  assert.deepEqual(await snapshot(), latestBefore)
  stage = 'cron-day7'
  clockDate = '2026-12-07'
  await runContractsReconcile()
  assert.equal(await status(future), 'INACTIVE')
  assert.equal(await status(stale), 'INACTIVE')
  const afterCron = await snapshot()
  await runContractsReconcile()
  assert.equal((await snapshot()).employee_employment_histories, afterCron.employee_employment_histories)
  assert.equal((await execute([item(immediate, 'RESIGN', '2026-12-07')])).status, 409)
  console.log(JSON.stringify({ result: 'PASS_BATCH_EMPLOYEE_EXIT', previewRollback: true, mixedExecute: true, atomicFailure: true, expiredToday: true, stalePreview: true, cronApply: true, replay: true, productionUntouched: true }))
} catch (error) {
  console.error(`FAIL_BATCH_EMPLOYEE_EXIT stage=${stage}: ${error.message}`)
  process.exitCode = 1
} finally {
  globalThis.Date = NativeDate
  if (server) await new Promise(resolve => server.close(resolve))
  if (pool) await pool.end()
  await admin.query(`DROP DATABASE IF EXISTS ${database}`)
  await admin.end()
}
