// Full private SQL payload rehearsal. Hard-coded isolated localhost only; never loads .env.
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { recruitmentLegacy } from '../apps/api/src/lib/recruitment-legacy.ts'
const mysql=createRequire(new URL('../apps/api/package.json',import.meta.url))('mysql2/promise')
const database='hris_semarang_refresh_artifacts_scratch'
const c=await mysql.createConnection({host:'127.0.0.1',port:33379,user:'root',timezone:'Z',multipleStatements:true,connectTimeout:3000})
const read=p=>fs.readFile(new URL(p,import.meta.url),'utf8')
const q=async(sql,p=[]) => (await c.query(sql,p))[0]
const n=async(sql,p=[]) => Number((await q(sql,p))[0].n)
const calls=(kind,mode='PREVIEW',backup=0,stopped=0)=>q(`CALL owner_semarang_${kind==='employee'?'refresh_import':'recruitment_refresh'}_20261207(?,?,?,?)`,[database,mode,backup,stopped])
let stage='schema',checks=0
const pass=label=>{checks++;console.log('PASS '+label)}
async function install(kind){
  const sql=await read(`../artifacts/semarang-refresh/20261207_semarang_${kind}_import.sql`)
  assert.ok(!/__[A-Z_]+__/.test(sql))
  const [setup,rest]=sql.split('DELIMITER $$');await q(setup)
  for(const stmt of rest.split('DELIMITER ;')[0].split('$$').map(x=>x.trim()).filter(Boolean))await q(stmt)
}
async function fingerprint(){
  const tables=await q("SELECT TABLE_NAME name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME")
  const hash=createHash('sha256')
  for(const t of tables){hash.update(t.name);hash.update(JSON.stringify(await q(`SELECT * FROM \`${t.name}\``)))}
  return hash.digest('hex')
}
try{
  await q(`DROP DATABASE IF EXISTS ${database}`)
  await q((await read('../db/HRIS_PT_RESTU_SCHEMA_MYSQL.sql')).replaceAll('hris_pt_restu',database))
  const pre=await read('../db/migrations/20261123_employee_legacy_import_prerequisites.sql');await q(pre.slice(pre.indexOf('-- Internal archive marker')))
  const [[site]]=await c.query("SELECT id FROM sites WHERE code='SEMARANG'")
  await q("INSERT INTO departments(uid,site_id,code,name) VALUES(UUID(),?,'PROD','Produksi')",[site.id])
  await q("INSERT INTO positions(uid,code,name,category) VALUES(UUID(),'OPERATOR','Operator Produksi','PRODUCTION')")
  for(const letter of ['A','B','C','D','E'])await q('INSERT INTO production_modules(uid,site_id,code,name) VALUES(UUID(),?,?,?)',[site.id,`SMG-MOD-${letter}`,`Modul ${letter}`])
  for(const section of ['LINTING','PACKING','SLOP']){
    await q('INSERT INTO production_sections(uid,code,name) VALUES(UUID(),?,?)',[section,section])
    await q("INSERT INTO production_jobs(uid,code,name,position_id,default_unit_id) SELECT UUID(),?,?,p.id,u.id FROM positions p CROSS JOIN work_units u WHERE p.code='OPERATOR' AND u.code='PCS'",[`BORONGAN-${section}`,section])
  }
  await q('INSERT INTO production_module_sections(uid,production_module_id,production_section_id) SELECT UUID(),m.id,s.id FROM production_modules m CROSS JOIN production_sections s')
  await q("INSERT INTO production_job_rates(uid,site_id,production_job_id,unit_id,effective_from,rate_amount) SELECT UUID(),?,id,default_unit_id,'2026-01-01',1 FROM production_jobs",[site.id])
  // Other-site employee, facts, registry, recruitment and files must survive the whole package.
  await q("INSERT INTO employees(uid,identity_uid,employee_number,employee_type_id,employee_status_id,current_site_id,full_name,gender,join_date,national_id_number) SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SYNTH-OTHER',t.id,st.id,s.id,'SYNTHETIC OTHER SITE','MALE','2020-01-01','0000000000000001' FROM sites s CROSS JOIN employee_types t CROSS JOIN employee_statuses st WHERE s.code='KLATEN' AND t.code='BORONGAN' AND st.code='ACTIVE'")
  await q("INSERT INTO employee_identity_keys VALUES('NIK','0000000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')")
  await q("INSERT INTO attendance_records(uid,employee_id,site_id,business_date,attendance_status) SELECT UUID(),id,current_site_id,'2026-12-01','PRESENT' FROM employees")
  await q("INSERT INTO recruitment_candidates(uid,application_number,idempotency_key,site_id,full_name,gender,legacy_import_json) SELECT UUID(),'SYNTH-OTHER','SYNTH-OTHER',id,'SYNTHETIC CANDIDATE','MALE','{}' FROM sites WHERE code='KLATEN'")
  await q("INSERT INTO files(uid,storage_provider,storage_path,original_name,stored_name,mime_type,size_bytes) VALUES(UUID(),'S3','synthetic/retained','synthetic.png','synthetic.png','image/png',1)")
  await q("INSERT INTO employee_number_sequences(site_id,join_date,last_sequence) VALUES(?,'2026-12-05',999)",[site.id])
  const other=JSON.stringify(await q("SELECT * FROM employees WHERE employee_number='SYNTH-OTHER'"))
  // Match production's ordinary column and barcode trigger as well as the canonical generated column.
  if(process.argv.includes('--trigger-barcode')){
    await q('ALTER TABLE employees MODIFY COLUMN barcode VARCHAR(100) NULL')
    await q('CREATE TRIGGER trg_employees_barcode_bi BEFORE INSERT ON employees FOR EACH ROW SET NEW.barcode=NEW.employee_number')
  }
  stage='employee_install';await install('employee');stage='employee_preview'
  const before=await fingerprint();await calls('employee');assert.equal(await fingerprint(),before);pass('employee PREVIEW changes no application rows, including master inserts')
  await assert.rejects(calls('employee','EXECUTE'),/backup/);pass('backup and stopped-writer confirmations required')
  // Collisions are rejected during preview, not deferred to partial INSERT failures.
  await q("INSERT INTO employee_identity_keys(kind,value,identity_uid) SELECT 'NIK',national_id_number,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' FROM _smg_source WHERE national_id_number IS NOT NULL LIMIT 1")
  await assert.rejects(calls('employee'),/registry/)
  await q("DELETE FROM employee_identity_keys WHERE identity_uid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' AND value<>'0000000000000001'");pass('cross-site identity registry collision rejected')
  await q("ALTER TABLE audit_logs ADD CONSTRAINT synthetic_failure CHECK(module<>'EMPLOYEES')")
  const rollbackBefore=await fingerprint();await assert.rejects(calls('employee','EXECUTE',1,1),/CONSTRAINT/);assert.equal(await fingerprint(),rollbackBefore)
  await q('ALTER TABLE audit_logs DROP CONSTRAINT synthetic_failure');pass('late failure rolls back employees, contracts, identity keys and masters')
  stage='employee_execute';await calls('employee','EXECUTE',1,1)
  assert.equal(await n('SELECT COUNT(*) n FROM employees WHERE current_site_id=?',[site.id]),758)
  assert.equal(await n('SELECT COUNT(*) n FROM employee_contracts'),1352)
  assert.equal(await n('SELECT COUNT(*) n FROM employee_contracts WHERE status=\'ACTIVE\''),271)
  assert.equal(await n('SELECT COUNT(*) n FROM employee_job_assignments'),260)
  assert.equal(await n('SELECT COUNT(*) n FROM employee_shift_assignments'),271)
  assert.equal(await n('SELECT COUNT(*) n FROM employee_employment_histories'),271)
  assert.equal(await n('SELECT COUNT(*) n FROM employee_documents'),90);pass('full employee, contract, shift, job, history and document counts')
  assert.equal(await n('SELECT COUNT(*) n FROM production_modules'),5);pass('existing modules retained without new archive modules')
  assert.equal(await n('SELECT COUNT(*) n FROM employees WHERE is_pocokan=1'),198)
  assert.equal(await n("SELECT COUNT(*) n FROM employees WHERE is_pocokan=1 AND origin_factory='DJIRAK'"),81)
  assert.equal(await n("SELECT COUNT(*) n FROM employees WHERE is_pocokan=1 AND origin_factory='RAJS'"),78)
  assert.equal(await n('SELECT COUNT(*) n FROM employees WHERE is_pocokan=1 AND origin_factory IS NULL'),39)
  assert.equal(await n('SELECT COUNT(*) n FROM employees WHERE is_pocokan=0 AND origin_factory IS NOT NULL'),0);pass('all 198 Pocokan flags and origin factories preserved')
  const overrides=await q("SELECT gender,employee_number,barcode,notes FROM employees WHERE JSON_EXTRACT(notes,'$.legacyImport.approvedOverrides.gender.value') IS NOT NULL")
  assert.equal(overrides.length,167)
  assert.ok(overrides.every(r=>r.gender==='MALE'&&JSON.parse(r.notes).legacyImport.raw['22:JENIS KELAMIN']===''));pass('167 approved male defaults retain blank source gender')
  const duplicates=await q("SELECT employee_number,barcode,notes FROM employees WHERE JSON_EXTRACT(notes,'$.legacyImport.sourceRow') IN (510,712)")
  assert.equal(duplicates.length,2)
  for(const r of duplicates){const p=JSON.parse(r.notes).legacyImport;assert.equal(r.employee_number,p.raw['2:ID']+p.approvedOverrides.employeeNumber.suffix);assert.equal(r.barcode,r.employee_number)};pass('both duplicate IDs receive approved A/B suffixes and matching barcodes')
  assert.equal(await n('SELECT COUNT(*) n FROM employee_identity_keys'),723)
  assert.equal(await n('SELECT COUNT(*) n FROM employees WHERE identity_uid IS NULL'),0)
  assert.equal(await n("SELECT COUNT(*) n FROM employees e JOIN _smg_source x ON x.uid=e.uid WHERE NOT(e.barcode<=>x.employee_number)"),0);pass('identity registry, Pocokan provenance and source barcodes verified')
  const summary=JSON.parse(await read('../artifacts/semarang-refresh/migration-summary.json'))
  for(const h of summary.heldRows.filter(h=>h.sheet==='DATABASE KARYAWAN'))assert.equal(await n("SELECT COUNT(*) n FROM employees WHERE JSON_UNQUOTE(JSON_EXTRACT(notes,'$.legacyImport.sourceRow'))=?",[String(h.row)]),0)
  assert.equal(await n("SELECT COUNT(*) n FROM employee_contracts WHERE status='ACTIVE' AND end_date<'2026-12-07'"),0);pass('all held rows excluded and current contracts cover baseline')
  assert.equal(await n("SELECT last_sequence n FROM employee_number_sequences WHERE site_id=? AND join_date='2026-12-05'",[site.id]),999)
  const importedBefore=await fingerprint();await calls('employee','EXECUTE',1,1);assert.equal(await fingerprint(),importedBefore);pass('employee replay changes nothing; high sequence retained')
  await install('recruitment');stage='candidate_preview'
  const recBefore=await fingerprint();await calls('recruitment');assert.equal(await fingerprint(),recBefore);pass('candidate PREVIEW changes no application data')
  stage='candidate_execute';await calls('recruitment','EXECUTE',1,1)
  assert.equal(await n('SELECT COUNT(*) n FROM recruitment_candidates WHERE site_id=?',[site.id]),417)
  assert.equal(await n('SELECT COUNT(*) n FROM recruitment_candidate_files'),834)
  assert.equal(await n('SELECT COUNT(*) n FROM recruitment_status_events'),417)
  const candidates=await q('SELECT legacy_import_json,privacy_consent_at,submitted_at FROM recruitment_candidates WHERE site_id=?',[site.id])
  assert.ok(candidates.every(r=>recruitmentLegacy(r.legacy_import_json)&&!r.privacy_consent_at&&!r.submitted_at));pass('417 candidates preserve provenance, links and unknown consent/date')
  const finalBefore=await fingerprint();await calls('recruitment','EXECUTE',1,1);assert.equal(await fingerprint(),finalBefore);pass('candidate replay changes nothing')
  assert.equal(JSON.stringify(await q("SELECT * FROM employees WHERE employee_number='SYNTH-OTHER'")),other)
  assert.equal(await n('SELECT COUNT(*) n FROM attendance_records'),1)
  assert.equal(await n('SELECT COUNT(*) n FROM files'),1)
  assert.equal(await n("SELECT COUNT(*) n FROM recruitment_candidates WHERE application_number='SYNTH-OTHER'"),1);pass('other-site employee, attendance, recruitment and R2 metadata remain intact')
  console.log(JSON.stringify({result:'PASS_SEMARANG_ARTIFACT_REHEARSAL',checks,triggerBarcode:process.argv.includes('--trigger-barcode'),productionDatabaseUntouched:true}))
}catch(e){console.error('SEMARANG_REHEARSAL_FAILED',stage,e.code??e.name,stage==='schema'||e.sqlMessage?.startsWith('STOP:')?e.sqlMessage:'');process.exitCode=1}
finally{await q(`DROP DATABASE IF EXISTS ${database}`).catch(()=>{});await c.end()}
