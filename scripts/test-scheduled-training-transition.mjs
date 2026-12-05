// Disposable localhost integration rehearsal. Never reads .env or accepts a DB URL.
// Run: node --import=./apps/api/node_modules/tsx/dist/loader.mjs scripts/test-scheduled-training-transition.mjs
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
const require = createRequire(new URL('../apps/api/package.json', import.meta.url))
const mysql = require('mysql2/promise')
const express = require('express')
const database = `hris_training_transition_scratch_${process.pid}`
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
  const borongan = await one("SELECT id FROM employee_types WHERE code='BORONGAN'")
  const active = await one("SELECT id FROM employee_statuses WHERE code='ACTIVE'")
  await admin.query("INSERT INTO departments(uid,site_id,code,name) VALUES(UUID(),?,'PROD','Produksi')", [site.id])
  await admin.query("INSERT INTO positions(uid,code,name,category) VALUES(UUID(),'OPERATOR','Operator','PRODUCTION')")
  await admin.query("INSERT INTO production_modules(uid,site_id,code,name) VALUES(UUID(),?,'DEMO-MOD','Demo Modul')", [site.id])
  await admin.query("INSERT INTO production_sections(uid,code,name) VALUES(UUID(),'LINTING','Linting')")
  await admin.query('INSERT INTO production_module_sections(uid,production_module_id,production_section_id) SELECT UUID(),m.id,s.id FROM production_modules m CROSS JOIN production_sections s')
  const department = await one('SELECT id FROM departments LIMIT 1')
  const position = await one('SELECT id FROM positions LIMIT 1')
  const mapping = await one('SELECT id,uid FROM production_module_sections LIMIT 1')
  await admin.query("INSERT INTO shifts(uid,site_id,code,name,start_time,end_time) VALUES(UUID(),?,'DEMO','Demo','06:00:00','15:00:00')", [site.id])
  const shift = await one('SELECT id FROM shifts LIMIT 1')
  await admin.query("INSERT INTO production_jobs(uid,code,name,position_id,default_unit_id) SELECT UUID(),'DEMO-LINTING','Demo Linting',?,id FROM work_units WHERE code='PCS'", [position.id])
  const job = await one('SELECT id,default_unit_id FROM production_jobs LIMIT 1')
  await admin.query("INSERT INTO production_job_rates(uid,site_id,production_job_id,unit_id,effective_from,rate_amount) VALUES(UUID(),?,?,?,'2026-01-01',1)", [site.id, job.id, job.default_unit_id])
  await admin.query("INSERT INTO system_settings(uid,site_id,setting_key,setting_value) VALUES(UUID(),?,'contract.pkwt.target.LINTING',?)", [site.id, JSON.stringify({ value: 100, unit: 'PCS' })])

  async function seedEmployee(label, sourceEnd = '2026-12-06') {
    const uid = randomUUID(), sourceUid = randomUUID()
    await admin.query(`INSERT INTO employees(uid,employee_number,employee_type_id,employee_status_id,current_site_id,current_department_id,current_position_id,current_production_module_section_id,full_name,gender,join_date)
      VALUES(?,?,?,?,?,?,?,?,?,'MALE','2026-01-01')`, [uid, `SYNTH-${label}`, training.id, active.id, site.id, department.id, position.id, mapping.id, `Synthetic ${label}`])
    const employee = await one('SELECT id FROM employees WHERE uid=?', [uid])
    await admin.query(`INSERT INTO employee_employment_histories(uid,employee_id,site_id,department_id,position_id,production_module_section_id,employee_type_id,employee_status_id,effective_from,change_type)
      VALUES(UUID(),?,?,?,?,?,?,?,'2026-01-01','INITIAL')`, [employee.id, site.id, department.id, position.id, mapping.id, training.id, active.id])
    await admin.query(`INSERT INTO employee_contracts(uid,employee_id,contract_number,contract_type_id,sequence_number,start_date,end_date,status)
      SELECT ?,?,?,id,1,'2026-01-01',?,'ACTIVE' FROM contract_types WHERE code='TRAINING'`, [sourceUid, employee.id, `TRAINING-SYNTH-${label}`, sourceEnd])
    await admin.query("INSERT INTO employee_shift_assignments(uid,employee_id,shift_id,effective_from) VALUES(UUID(),?,?,'2026-01-01')", [employee.id, shift.id])
    await admin.query("INSERT INTO employee_job_assignments(uid,employee_id,production_job_id,site_id,effective_from,is_primary) VALUES(UUID(),?,?,?,'2026-01-01',1)", [employee.id, job.id, site.id])
    return { uid, id: employee.id, sourceUid }
  }
  const mutation = { site: 'JEPARA', department: 'Produksi', position: 'Operator', productionModuleSectionUid: mapping.uid,
    employeeType: 'BORONGAN', workGroup: '', changeType: 'TYPE_CHANGE', effectiveFrom: '2026-12-07', reason: 'Synthetic training transition' }
  async function plan(employee) {
    const scheduled = await request(`/${employee.uid}/scheduled-mutations`, mutation)
    assert.equal(scheduled.status, 201, `${stage}: mutation ${JSON.stringify(scheduled.body)}`)
    const contract = await request(`/${employee.uid}/contracts`, { contractType: 'PKWT', startDate: '2026-12-07', endDate: '2027-12-06' })
    assert.equal(contract.status, 201, `${stage}: contract ${JSON.stringify(contract.body)}`)
    return { mutationUid: scheduled.body.uid, contractUid: contract.body.uid }
  }
  stage = 'plan'
  const employee = await seedEmployee('SUCCESS')
  const plan1 = await plan(employee)
  assert.equal((await one('SELECT employee_type_id n FROM employees WHERE id=?', [employee.id])).n, training.id)
  const pending = await one('SELECT terms_json terms FROM employee_contracts WHERE uid=?', [plan1.contractUid])
  assert.equal(JSON.parse(pending.terms).scheduledTrainingTransition.mutationUid, plan1.mutationUid)
  stage = 'future-print-and-edit'
  await admin.query("UPDATE employees SET national_id_number='0000000000000001',address='Alamat Dummy' WHERE id=?", [employee.id])
  const printed = await request(`/contracts/${plan1.contractUid}/print-snapshot`, {})
  assert.equal(printed.status, 200, JSON.stringify(printed.body))
  assert.equal(printed.body.employee.position, 'Operator')
  assert.equal(printed.body.employment.productionSection.code, 'LINTING')
  const contractEdit = { contractType: 'PKWT', startDate: '2026-12-07', endDate: '2027-12-06', notes: 'Synthetic updated note' }
  const edited = await request(`/contracts/${plan1.contractUid}`, contractEdit, 'PATCH')
  assert.equal(edited.status, 204, JSON.stringify(edited.body))
  assert.equal((await request(`/contracts/${plan1.contractUid}`, { ...contractEdit, startDate: '2026-12-08' }, 'PATCH')).status, 409)
  assert.equal(JSON.parse((await one('SELECT terms_json terms FROM employee_contracts WHERE uid=?', [plan1.contractUid])).terms).scheduledTrainingTransition.mutationUid, plan1.mutationUid)
  assert.equal((await one('SELECT employee_type_id n FROM employees WHERE id=?', [employee.id])).n, training.id)
  stage = 'guards'
  assert.equal((await request(`/scheduled-mutations/${plan1.mutationUid}`, mutation, 'PATCH')).status, 409)
  assert.equal((await request(`/scheduled-mutations/${plan1.mutationUid}/cancel`, {})).status, 409)
  assert.equal((await request(`/${employee.uid}/contracts`, { contractType: 'PKWT', startDate: '2026-12-07', endDate: '2027-12-06' })).status, 409)
  const { transitionContract } = await import('../apps/api/src/lib/contract-lifecycle.ts')
  await transitionContract(plan1.contractUid, 'schedule', {})
  await assert.rejects(transitionContract(employee.sourceUid, 'terminate', { effectiveDate: '2026-12-05', reason: 'Synthetic cancel guard' }))
  const overlap = await seedEmployee('OVERLAP', '2026-12-07')
  assert.equal((await request(`/${overlap.uid}/scheduled-mutations`, mutation)).status, 409)
  stage = 'not-due'
  await runContractsReconcile()
  assert.equal((await one('SELECT status FROM scheduled_employee_mutations WHERE uid=?', [plan1.mutationUid])).status, 'SCHEDULED')
  stage = 'rollback-plan'
  const failure = await seedEmployee('ROLLBACK')
  const plan2 = await plan(failure)
  await transitionContract(plan2.contractUid, 'schedule', {})
  await admin.query('DELETE FROM employee_shift_assignments WHERE employee_id=?', [failure.id])
  stage = 'batch-plan'
  const batchEmployee = await seedEmployee('BATCH')
  const batchPlan = await plan(batchEmployee)
  await transitionContract(batchPlan.contractUid, 'schedule', {})
  assert.equal((await request('/contracts/batch/activation-preview', { contractUids: [batchPlan.contractUid] })).body.canActivate, false)
  stage = 'apply-day-7'
  clockDate = '2026-12-07'
  const batchPreview = await request('/contracts/batch/activation-preview', { contractUids: [batchPlan.contractUid] })
  assert.equal(batchPreview.body.canActivate, true, JSON.stringify(batchPreview.body))
  const batchActivated = await request('/contracts/batch/activate', { contractUids: [batchPlan.contractUid] })
  assert.equal(batchActivated.status, 200, JSON.stringify(batchActivated.body))
  assert.equal((await one('SELECT status FROM employee_contracts WHERE uid=?', [batchPlan.contractUid])).status, 'ACTIVE')
  assert.equal((await one('SELECT status FROM scheduled_employee_mutations WHERE uid=?', [batchPlan.mutationUid])).status, 'APPLIED')
  const reconciliation = await runContractsReconcile()
  const successSchedule = await one('SELECT status,failure_reason reason FROM scheduled_employee_mutations WHERE uid=?', [plan1.mutationUid])
  assert.equal(successSchedule.status, 'APPLIED', `Day7: ${JSON.stringify(successSchedule)}; ${JSON.stringify(reconciliation.scheduledMutations)}`)
  assert.equal((await one('SELECT employee_type_id n FROM employees WHERE id=?', [employee.id])).n, borongan.id)
  assert.equal((await one('SELECT status FROM employee_contracts WHERE uid=?', [employee.sourceUid])).status, 'EXPIRED')
  assert.equal((await one('SELECT status FROM employee_contracts WHERE uid=?', [plan1.contractUid])).status, 'ACTIVE')
  assert.equal((await one('SELECT status FROM scheduled_employee_mutations WHERE uid=?', [plan1.mutationUid])).status, 'APPLIED')
  assert.equal((await one('SELECT employee_type_id n FROM employee_employment_histories WHERE employee_id=? AND effective_to=\'2026-12-06\'', [employee.id])).n, training.id)
  stage = 'atomic-rollback'
  assert.equal((await one('SELECT employee_type_id n FROM employees WHERE id=?', [failure.id])).n, training.id)
  assert.equal((await one('SELECT status FROM employee_contracts WHERE uid=?', [failure.sourceUid])).status, 'ACTIVE')
  assert.equal((await one('SELECT status FROM employee_contracts WHERE uid=?', [plan2.contractUid])).status, 'SCHEDULED')
  assert.equal((await one('SELECT status FROM scheduled_employee_mutations WHERE uid=?', [plan2.mutationUid])).status, 'FAILED')
  assert.equal((await one('SELECT COUNT(*) n FROM employee_employment_histories WHERE employee_id=?', [failure.id])).n, 1)
  stage = 'late-retry'
  clockDate = '2026-12-08'
  await admin.query("INSERT INTO employee_shift_assignments(uid,employee_id,shift_id,effective_from) VALUES(UUID(),?,?,'2026-01-01')", [failure.id, shift.id])
  const retry = await request(`/scheduled-mutations/${plan2.mutationUid}/retry`, {})
  assert.equal(retry.status, 200)
  assert.equal(retry.body.status, 'APPLIED', JSON.stringify(retry.body))
  const before = await one('SELECT COUNT(*) n FROM employee_employment_histories WHERE employee_id=?', [failure.id])
  await runContractsReconcile()
  assert.equal((await one('SELECT COUNT(*) n FROM employee_employment_histories WHERE employee_id=?', [failure.id])).n, before.n)
  assert.equal((await one('SELECT DATE_FORMAT(effective_from,\'%Y-%m-%d\') d FROM employee_employment_histories WHERE employee_id=? AND effective_to IS NULL', [failure.id])).d, '2026-12-07')
  console.log(JSON.stringify({ result: 'PASS_SCHEDULED_TRAINING_TRANSITION', planning: true, overlapGuard: true,
    linkedEditCancelGuard: true, futurePrint: true, linkedContractEdit: true, batchActivation: true,
    day7Atomic: true, rollback: true, lateRetry: true, replay: true, productionUntouched: true }))
} catch (error) {
  console.error(`FAIL_SCHEDULED_TRAINING_TRANSITION stage=${stage}: ${error.message}`)
  process.exitCode = 1
} finally {
  globalThis.Date = NativeDate
  if (server) await new Promise(resolve => server.close(resolve))
  if (pool) await pool.end()
  await admin.query(`DROP DATABASE IF EXISTS ${database}`)
  await admin.end()
}
