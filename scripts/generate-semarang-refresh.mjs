// Offline only: no .env, database connections, network or changes to the workbook.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { stableUid, isoDate, encodedNumber, contractChain, primaryNiks, sqlValue } from './klaten-legacy-import-core.mjs'
import { googleDriveDocument } from '../apps/api/src/lib/google-drive-document.ts'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const require=createRequire(path.join(root,'apps/api/package.json'))
const ExcelJS=require('exceljs')
const baseline='2026-12-07'
const buffer=await fs.readFile(path.join(root,'docs/excel-source/Database Semarang - 20261205.xlsx'))
const hash=createHash('sha256').update(buffer).digest('hex')
// Pin after source review; never silently regenerate against an edited workbook.
const expectedHash='c19bcc54a7a3025748501bbe9d54eca0d10b45038b58f2cba377151c471075f5'
if(hash!==expectedHash) throw new Error('Semarang workbook changed; review source before regenerating')
const uid=tag=>stableUid(`semarang:${hash}:${tag}`)
const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer)
const text=(r,c)=>r.getCell(c).text.trim()
const upper=(r,c)=>text(r,c).toUpperCase()
const adjustments=[],held=[]
const date=v=>{
  const parsed=isoDate(v);if(parsed)return parsed
  if(typeof v!=='string')return null
  const m=v.trim().match(/^(\d{1,2})\s+(Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des)\s+(\d{4})$/i)
  if(!m)return null
  const months=['jan','feb','mar','apr','mei','jun','jul','agu','sep','okt','nov','des']
  return isoDate(`${m[3]}-${months.indexOf(m[2].toLowerCase())+1}-${m[1]}`)
}
const limited=(v,max,row,field)=>{
  if(!v)return null
  if([...v].length<=max)return v
  adjustments.push({row,field,reason:'overlength_preserved_in_snapshot'});return null
}
const education={'SMA/K':'SENIOR_SECONDARY',SMA:'SENIOR_SECONDARY',SMK:'SENIOR_SECONDARY',SMP:'JUNIOR_SECONDARY',SLTP:'JUNIOR_SECONDARY',SD:'PRIMARY','TAMAT SD':'PRIMARY','TIDAK TAMAT SD':'NOT_COMPLETED_PRIMARY','BELUM TAMAT SD':'NOT_COMPLETED_PRIMARY',MA:'SENIOR_SECONDARY',MI:'PRIMARY','DIPLOMA IV/STRATA I':'DIPLOMA_IV_BACHELOR','BELUM TAMAT SD/SEDERAJAT':'NOT_COMPLETED_PRIMARY','TIDAK/BELUM SEKOLAH':'NO_SCHOOLING',S1:'DIPLOMA_IV_BACHELOR',D3:'DIPLOMA_III'}
const gender=v=>({'LAKI-LAKI':'MALE','LAKI LAKI':'MALE',PEREMPUAN:'FEMALE'})[v]??null
const marital=v=>({'BELUM KAWIN':'SINGLE',KAWIN:'MARRIED','CERAI HIDUP':'DIVORCED','CERAI MATI':'WIDOWED'})[v]??null
const rtrw=v=>{const m=v.replaceAll(' ','').match(/^(\d{1,3})\/(\d{1,3})$/);return m?`${m[1].padStart(3,'0')}/${m[2].padStart(3,'0')}`:/^\d{6}$/.test(v)?`${v.slice(0,3)}/${v.slice(3)}`:null}
function snapshot(sheet,row){
  return Object.fromEntries(Array.from({length:sheet.columnCount},(_,i)=>{
    const c=row.getCell(i+1),v=c.value
    return [`${i+1}:${text(sheet.getRow(1),i+1)}`,v&&typeof v==='object'&&'hyperlink' in v?{text:c.text,hyperlink:v.hyperlink}:c.text]
  }))
}
function document(row,col,sheet){
  const c=row.getCell(col),input=c.value?.hyperlink||text(row,col)
  if(!input)return null
  const doc=googleDriveDocument(input)
  if(!doc)adjustments.push({sheet,row:row.number,field:`document_${col}`,reason:'unsupported_url_preserved_in_snapshot'})
  return doc?.url??null
}
function inserts(table,items){
  if(!items.length)return ''
  const cols=Object.keys(items[0]),chunks=[]
  for(let i=0;i<items.length;i+=25)chunks.push(`INSERT INTO ${table}(${cols.join(',')}) VALUES\n${items.slice(i,i+25).map(r=>'('+cols.map(c=>sqlValue(r[c])).join(',')+')').join(',\n')};`)
  return chunks.join('\n')
}
const sheet=workbook.getWorksheet('DATABASE KARYAWAN')
for(const [c,h] of Object.entries({1:'SITE',2:'ID',3:'NAMA LENGKAP (SESUAI KTP)',5:'STATUS KARYAWAN',6:'MODUL',7:'JABATAN',14:'STATUS (Aktif/Tidak Aktif)',46:'POCOKAN/NON',47:'ASAL POCOKAN'}))if(text(sheet.getRow(1),+c)!==h)throw new Error(`Unexpected employee header ${c}`)
const source=[];sheet.eachRow((r,i)=>{if(i>1&&text(r,3))source.push(r)})
if(source.length!==790)throw new Error('Employee source scope changed')
const idGroups=new Map()
for(const r of source){const id=upper(r,2);if(id){const a=idGroups.get(id)||[];a.push(r.number);idGroups.set(id,a)}}
const rows=[],documents=[],positions=new Map()
const typeHeld=r=>upper(r,5)==='BULANAN'&&upper(r,14)==='AKTIF'
const suffixes=new Map()
for(const group of idGroups.values())if(group.length>1){if(group.length!==2)throw new Error('Unexpected duplicate ID group');group.forEach((row,i)=>suffixes.set(row,i===0?'A':'B'))}
for(const row of source){
  const i=row.number,status=({AKTIF:'ACTIVE',RESIGN:'RESIGNED','NON AKTIF':'INACTIVE'})[upper(row,14)]
  const reasons=typeHeld(row)?['active_bulanan_unknown_join_date']:[]
  if(reasons.length){held.push({sheet:sheet.name,row:i,reasons});continue}
  if(upper(row,1)!=='SEMARANG'||!status)throw new Error(`Invalid employee site/status row ${i}`)
  const type=({BORONG:'BORONGAN',TRAINING:'TRAINING',HARIAN:'HARIAN',BULANAN:'BULANAN'})[upper(row,5)]
  if(!type||!['NON','POCOKAN'].includes(upper(row,46))||(upper(row,46)==='NON'&&text(row,47)))throw new Error(`Unexpected employee type/pocokan row ${i}`)
  const active=status==='ACTIVE',production=['BORONGAN','TRAINING'].includes(type)
  let training=date(row.getCell(10).value),borong=date(row.getCell(11).value)
  let join=type==='BORONGAN'?borong:type==='TRAINING'?training:date(row.getCell(12).value)
  if(active&&(!join||join>baseline))throw new Error(`Invalid active join date row ${i}`)
  if(training&&borong&&training>borong){if(active)throw new Error(`Invalid active phases row ${i}`);training=null;adjustments.push({row:i,field:'join_date_training',reason:'reversed_archive_phases_preserved_in_snapshot'})}
  let end=status==='RESIGNED'?date(row.getCell(15).value):null
  if(end&&join&&end<join){end=null;adjustments.push({row:i,field:'resign_date',reason:'pre_join_end_preserved_in_snapshot'})}
  // No date is invented for legacy unknown fields.
  const mod=upper(row,6).match(/^MODUL (A|B|C|D|E)$/)?.[1]
  const section=({LINTING:'LINTING',PACKING:'PACKING',SLOP:'SLOP'})[upper(row,7)]??null
  if(production&&(!mod||!section))throw new Error(`Missing production mapping row ${i}`)
  const position=active?(production?'OPERATOR':`SMG_${upper(row,7).replace(/[^A-Z0-9]+/g,'_').slice(0,26)}`):null
  if(active&&!production){const name=text(row,7);if(!name)throw new Error(`Missing staff title row ${i}`);if(positions.has(position)&&positions.get(position).name!==name)throw new Error(`Staff code collision row ${i}`);positions.set(position,{code:position,name,category:'STAFF'})}
  const dep=active?(production||upper(row,9).startsWith('PRODUKSI')?'PROD':'SMG_OFFICE'):null
  const edu=education[upper(row,29)]??null
  if(text(row,29)&&!edu)adjustments.push({row:i,field:'education_level',reason:'ambiguous_education_preserved_in_snapshot'})
  const raw=snapshot(sheet,row),originalNumber=upper(row,2),number=originalNumber+(suffixes.get(i)||'')
  if(!gender(upper(row,22))){if(active)throw new Error(`Unexpected missing active gender row ${i}`);adjustments.push({row:i,field:'gender',reason:'owner_confirmed_male_default_20261207'})}
  if(suffixes.has(i))adjustments.push({row:i,field:'employee_number',reason:`owner_confirmed_duplicate_suffix_${suffixes.get(i)}`})
  const values={source_row:i,uid:uid(`employee:${i}`),employee_number:number,type_code:type,status_code:status,is_pocokan:upper(row,46)==='POCOKAN'?1:0,origin_factory:upper(row,46)==='POCOKAN'?limited(text(row,47),150,i,'origin_factory'):null,
    module_code:production?`SMG-MOD-${mod}`:null,section_code:production?section:null,
    full_name:limited(text(row,3),150,i,'full_name'),nickname:limited(text(row,4),100,i,'nickname'),national_id_number:null,
    family_card_number:limited(text(row,18),30,i,'family_card_number'),gender:gender(upper(row,22))??'MALE',birth_place:limited(text(row,19),100,i,'birth_place'),birth_date:date(row.getCell(20).value),
    address:text(row,23)||null,rtrw:rtrw(text(row,24)),kelurahan:limited(text(row,25),100,i,'kelurahan'),kecamatan:limited(text(row,26),100,i,'kecamatan'),city:limited(text(row,27),100,i,'city'),
    position_code:position,department_code:dep,education_level:edu,religion:limited(text(row,30),30,i,'religion'),marital_status:marital(upper(row,31)),phone:limited(text(row,32),30,i,'phone'),email:limited(text(row,33).toLowerCase(),191,i,'email'),
    bpjs_health_number:limited(text(row,36),30,i,'bpjs_health_number'),bpjs_employment_number:limited(text(row,37),30,i,'bpjs_employment_number'),join_date:join,join_date_training:training,join_date_borong:borong,resign_date:end,resign_reason:status==='RESIGNED'?limited(text(row,16),255,i,'resign_reason'):null,
    notes:JSON.stringify({legacyImport:{sourceHash:hash,sourceSheet:sheet.name,sourceRow:i,baseline,cutoff:'2026-12-05',raw,approvedOverrides:{...(!gender(upper(row,22))?{gender:{value:'MALE',confirmedOn:'2026-12-07'}}:{}),...(suffixes.has(i)?{employeeNumber:{suffix:suffixes.get(i),confirmedOn:'2026-12-07'}}:{})},identityPolicy:'Klaten primary NIK policy; no inferred rehire links'}})}
  if(!values.full_name||Buffer.byteLength(values.notes)>65000)throw new Error(`Invalid name/snapshot size row ${i}`)
  rows.push({row:i,status,type,number,originalNumber,uid:values.uid,rawNik:text(row,17),values})
  for(const [c,kind] of [[38,'KTP'],[39,'KK']]){const url=document(row,c,sheet.name);if(url)documents.push({uid:uid(`document:${i}:${kind}`),employee_uid:values.uid,document_type:kind,external_url:url})}
}
if(rows.length!==758||rows.filter(r=>r.status==='ACTIVE').length!==271||held.length!==32)throw new Error('Approved employee/held scope changed')
const niks=primaryNiks(rows),numbers=new Map(),contracts=[],counter=new Map(),emails=new Set()
for(const r of rows){
  const v=r.values;v.national_id_number=niks.get(r.row)??null
  if(r.status==='ACTIVE'&&!v.national_id_number)throw new Error(`Missing active NIK row ${r.row}`)
  if(r.rawNik&&!v.national_id_number)adjustments.push({row:r.row,field:'national_id_number',reason:'invalid_or_duplicate_preserved_in_snapshot'})
  if(v.email){if(emails.has(v.email))throw new Error(`Duplicate email row ${r.row}`);emails.add(v.email)}
  const n=encodedNumber(r.originalNumber)
  if(n){const key=`${n.prefix}:${n.date}`;const old=numbers.get(key);if(!old||old.last_sequence<n.sequence)numbers.set(key,{prefix:n.prefix,join_date:n.date,last_sequence:n.sequence})}
  if(r.status!=='ACTIVE')continue
  for(const c of contractChain(v.join_date,baseline)){
    const month=c.from.slice(0,7),seq=(counter.get(month)||0)+1;counter.set(month,seq)
    contracts.push({uid:uid(`contract:${r.row}:${c.seq}`),employee_uid:r.uid,contract_number:`PKWT/RSIASMG-HR/${String(seq).padStart(3,'0')}/${['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][+c.from.slice(5,7)-1]}/${c.from.slice(0,4)}`,type_code:'PKWT',sequence_number:c.seq,start_date:c.from,end_date:c.to,status:c.status})
  }
}
const recSheet=workbook.getWorksheet('REKRUTMEN'),candidates=[],recRaw=[]
recSheet.eachRow((r,i)=>{if(i<2)return;if(text(r,3))recRaw.push(r);else if(Array.from({length:37},(_,c)=>text(r,c+1)).some(Boolean))held.push({sheet:recSheet.name,row:i,reasons:['missing_full_name']})})
const recNiks=new Map();for(const r of recRaw){const n=text(r,15);recNiks.set(n,(recNiks.get(n)||0)+1)}
const activeNiks=new Set(rows.filter(r=>r.status==='ACTIVE').map(r=>r.values.national_id_number))
for(const r of recRaw){
  const i=r.number,n=text(r,15)
  if(upper(r,1)!=='SEMARANG'||!gender(upper(r,20)))throw new Error(`Invalid candidate site/gender row ${i}`)
  // A candidate is retained with its raw identity even if it conflicts with an employee;
  // like duplicate/invalid NIKs in the Klaten import, operational NIK remains NULL.
  const nationalId=/^\d{16}$/.test(n)&&recNiks.get(n)===1&&!activeNiks.has(n)?n:null
  if(!nationalId)adjustments.push({sheet:recSheet.name,row:i,field:'national_id_number',reason:'invalid_duplicate_or_active_employee_conflict_preserved_in_snapshot'})
  const values={full_name:limited(text(r,3),150,i,'candidate_name'),national_id_number:nationalId,family_card_number:/^\d{16}$/.test(text(r,16))?text(r,16):null,gender:gender(upper(r,20)),birth_place:limited(text(r,17),100,i,'birth_place'),birth_date:date(r.getCell(18).value),education_level:education[upper(r,27)]??null,address:text(r,21)||null,phone:limited(text(r,30),30,i,'phone'),email:limited(text(r,31).toLowerCase(),191,i,'email')}
  if(values.phone&&values.phone.length<8){values.phone=null;adjustments.push({sheet:recSheet.name,row:i,field:'phone',reason:'short_phone_preserved_in_snapshot'})}
  const raw=snapshot(recSheet,r),sourceEmployee={...values,employee_number:null,nickname:limited(text(r,4),100,i,'nickname'),rtrw:rtrw(text(r,22)),kelurahan:limited(text(r,23),100,i,'kelurahan'),kecamatan:limited(text(r,24),100,i,'kecamatan'),city:limited(text(r,25),100,i,'city'),religion:limited(text(r,28),30,i,'religion'),marital_status:marital(upper(r,29)),bpjs_health_number:limited(text(r,34),30,i,'bpjs_health_number'),bpjs_employment_number:limited(text(r,35),30,i,'bpjs_employment_number'),notes:JSON.stringify({legacyImport:{sourceHash:hash,sourceSheet:recSheet.name,sourceRow:i,raw}})}
  candidates.push({source_row:i,uid:uid(`candidate:${i}`),application_number:`LEG-SMG-261205-${String(i).padStart(5,'0')}`,idempotency_key:`smg261205:candidate:${i}`,...values,meta:JSON.stringify({sourceHash:hash,sourceSheet:recSheet.name,sourceRow:i,sourceEmployee}),ktp:document(r,36,recSheet.name),kk:document(r,37,recSheet.name)})
}
if(candidates.length!==417||held.filter(r=>r.sheet===recSheet.name).length!==0)throw new Error('Recruitment scope changed')
const archiveMappings=[],archiveModules=[]
let employeeSql=await fs.readFile(path.join(root,'scripts/semarang-refresh-employees.sql'),'utf8')
employeeSql=employeeSql.replace('-- __PAYLOAD__',[inserts('_smg_source',rows.map(r=>r.values)),inserts('_smg_contract_source',contracts),inserts('_smg_number_source',[...numbers.values()]),inserts('_smg_position_source',[...positions.values()]),inserts('_smg_doc_source',documents),inserts('_smg_archive_modules',archiveModules),inserts('_smg_archive_mappings',archiveMappings)].join('\n'))
let recruitmentSql=await fs.readFile(path.join(root,'scripts/semarang-refresh-recruitment.sql'),'utf8')
recruitmentSql=recruitmentSql.replace('__SOURCE_INSERTS__',candidates.map(r=>'('+Object.values(r).map(sqlValue).join(',')+')').join(',\n'))
const replacements={SOURCE_HASH:hash,IMPORT_UID:uid('employee-import-marker'),EMPLOYEE_COUNT:rows.length,ACTIVE_COUNT:271,JOB_COUNT:260,CONTRACT_COUNT:contracts.length,DOCUMENT_COUNT:documents.length,HELD_COUNT:32,REC_MARKER:uid('candidate-import-marker'),SOURCE_COUNT:417,REC_COUNT:candidates.length,REC_HELD_COUNT:0,REC_HELD_ROWS:held.filter(r=>r.sheet===recSheet.name).map(r=>r.row).join(',')||'0',DOC_COUNT:candidates.reduce((n,r)=>n+Number(!!r.ktp)+Number(!!r.kk),0)}
for(const [k,v] of Object.entries(replacements)){employeeSql=employeeSql.replaceAll(`__${k}__`,String(v));recruitmentSql=recruitmentSql.replaceAll(`__${k}__`,String(v))}
if(/__[A-Z_]+__/.test(employeeSql+recruitmentSql))throw new Error('Unresolved template placeholder')
const dir=path.join(root,'artifacts/semarang-refresh');await fs.mkdir(dir,{recursive:true})
await fs.writeFile(path.join(dir,'20261207_semarang_employee_import.sql'),employeeSql,{mode:0o600})
await fs.writeFile(path.join(dir,'20261207_semarang_recruitment_import.sql'),recruitmentSql,{mode:0o600})
const summary={sourceHash:hash,baseline,sourceEmployees:790,employees:rows.length,active:271,resigned:rows.filter(r=>r.status==='RESIGNED').length,inactive:rows.filter(r=>r.status==='INACTIVE').length,heldEmployees:32,contracts:contracts.length,activeContracts:contracts.filter(r=>r.status==='ACTIVE').length,documents:documents.length,primaryJobs:260,identityClaims:niks.size+emails.size,pocokan:rows.filter(r=>r.values.is_pocokan===1).length,genderOverrides:adjustments.filter(a=>a.field==='gender').length,archiveModules,archiveMappings,staffPositions:[...positions.values()],candidates:candidates.length,heldCandidates:0,candidateNullNik:candidates.filter(r=>!r.national_id_number).length,candidateDocuments:replacements.DOC_COUNT,heldRows:held,adjustments}
await fs.writeFile(path.join(dir,'migration-summary.json'),JSON.stringify(summary,null,2),{mode:0o600})
await fs.writeFile(path.join(dir,'held-rows.csv'),'sheet,source_row,reasons\n'+held.map(r=>`${r.sheet},${r.row},${r.reasons.join(';')}`).join('\n')+'\n',{mode:0o600})
console.log(JSON.stringify({employees:summary.employees,active:271,heldEmployees:32,contracts:summary.contracts,candidates:417,heldCandidates:0,documents:summary.documents,candidateDocuments:summary.candidateDocuments,privateDataNotLogged:true}))
