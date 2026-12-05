import { describe, expect, it, vi } from 'vitest'
import type { PoolConnection } from 'mysql2/promise'
import {
  assertNoLinkedTransitionContract, assertTypeChangeContractBoundary,
  resolveScheduledTrainingTransition, transitionMetadata, validateTransitionContract,
} from './scheduled-training-transition.js'

function fixture() {
  const source={id:10,uid:'source-contract',status:'ACTIVE',endDate:'2026-12-06',contractNumber:'TRAINING-DEMO'}
  const schedule={mutationUid:'mutation-demo',effectiveFrom:'2026-12-07',base_history_id:20,
    target_site_id:1,siteId:1,site:'JEPARA',currentSiteId:1,currentEmployeeType:'TRAINING',employeeType:'BORONGAN',
    target_employee_type_id:2,target_position_id:3,target_department_id:4,target_work_group_id:null,
    target_production_module_section_id:5,position:'Operator'}
  const open:any[]=[{...source,contractType:'TRAINING'}]
  const others:any[]=[]
  const changes:any[]=[]
  const linked:any[]=[]
  let sources:any[]=[source]
  const query=vi.fn(async(sql:string) => {
    if (sql.includes("ct.code='TRAINING'")) return [sources]
    if (sql.includes('SELECT sm.*')) return [[schedule]]
    if (sql.includes("c.status IN ('DRAFT','SCHEDULED','ACTIVE')")) return [open]
    if (sql.includes('SELECT c.uid FROM employee_contracts')) return [linked]
    if (sql.includes('id<>?')) return [others]
    if (sql.includes('scheduled_employee_status_changes')) return [changes]
    throw Error('Unexpected test query')
  })
  const conn={query} as unknown as PoolConnection
  return {conn,query,source,schedule,open,others,changes,linked,setSources:(value:any[])=>{sources=value}}
}

describe('scheduled Training to Borongan boundaries',()=>{
  it('allows only the natural expiry source while preserving current profile',async()=>{
    const f=fixture()
    await expect(assertTypeChangeContractBoundary(f.conn,1,'TRAINING','BORONGAN','2026-12-07')).resolves.toBeUndefined()
    expect(f.query.mock.calls[1][0]).toContain('c.end_date=DATE_SUB(?,INTERVAL 1 DAY)')
    expect(f.schedule.currentEmployeeType).toBe('TRAINING')
  })
  it('rejects an additional open contract and a non-Training change',async()=>{
    const f=fixture(); f.open.push({id:11,contractNumber:'OTHER',status:'DRAFT'})
    await expect(assertTypeChangeContractBoundary(f.conn,1,'TRAINING','BORONGAN','2026-12-07')).rejects.toMatchObject({status:409})
    await expect(assertTypeChangeContractBoundary(f.conn,1,'BORONGAN','BULANAN','2026-12-07')).rejects.toMatchObject({status:409})
  })
  it('rejects an overlapping, open-ended or gapped Training source',async()=>{
    const f=fixture();f.setSources([])
    await expect(resolveScheduledTrainingTransition(f.conn,1,'2026-12-07')).rejects.toMatchObject({status:409})
  })
  it('builds metadata and placement from the locked schedule and source',async()=>{
    const f=fixture();const p=await resolveScheduledTrainingTransition(f.conn,1,'2026-12-07')
    expect(p).toMatchObject({site:'JEPARA',employeeType:'BORONGAN',position:'Operator',mutationUid:'mutation-demo'})
    expect(transitionMetadata(JSON.stringify(p.termsJson))).toMatchObject({sourceContractUid:'source-contract',targetTypeId:2,baseHistoryId:20})
  })
  it('rejects simultaneous cross-site transition',async()=>{
    const f=fixture();f.schedule.siteId=2
    await expect(resolveScheduledTrainingTransition(f.conn,1,'2026-12-07')).rejects.toMatchObject({status:422})
  })
  it('freezes a linked schedule until the PKWT is cancelled',async()=>{
    const f=fixture();f.linked.push({uid:'pkwt-demo'})
    await expect(assertNoLinkedTransitionContract(f.conn,'mutation-demo')).rejects.toMatchObject({status:409})
    f.linked.length=0
    await expect(assertNoLinkedTransitionContract(f.conn,'mutation-demo')).resolves.toBeUndefined()
  })
  it('rechecks linked placement and overlap at scheduling/activation',async()=>{
    const f=fixture();const p=await resolveScheduledTrainingTransition(f.conn,1,'2026-12-07')
    const contract={id:11,employee_id:1,contractType:'PKWT',contractStartDate:'2026-12-07',contractEndDate:'2027-12-06',terms_json:p.termsJson} as any
    await expect(validateTransitionContract(f.conn,contract,'schedule')).resolves.toBeDefined()
    f.schedule.target_position_id=99
    await expect(validateTransitionContract(f.conn,contract,'activate')).rejects.toThrow('telah berubah')
    f.schedule.target_position_id=3;f.others.push({uid:'overlap'})
    await expect(validateTransitionContract(f.conn,contract,'activate')).rejects.toThrow('bertumpang tindih')
  })
  it('rejects pending termination instead of treating it as natural expiry',async()=>{
    const f=fixture();const p=await resolveScheduledTrainingTransition(f.conn,1,'2026-12-07');f.changes.push({id:9})
    await expect(validateTransitionContract(f.conn,{id:11,employee_id:1,contractType:'PKWT',contractStartDate:'2026-12-07',terms_json:p.termsJson} as any,'activate'))
      .rejects.toThrow('status kerja terjadwal')
  })
  it('rejects an unrelated future Training draft even beyond the linked PKWT period',async()=>{
    const f=fixture();const p=await resolveScheduledTrainingTransition(f.conn,1,'2026-12-07')
    const contract={id:11,employee_id:1,contractType:'PKWT',contractStartDate:'2026-12-07',
      contractEndDate:'2027-12-06',terms_json:p.termsJson} as any
    f.open.push({id:11,status:'SCHEDULED',contractType:'PKWT',termsJson:p.termsJson},
      {id:12,status:'DRAFT',contractType:'TRAINING',startDate:'2028-01-01',endDate:'2028-12-31'})
    await expect(validateTransitionContract(f.conn,contract,'schedule')).rejects.toMatchObject({status:409})
    await expect(validateTransitionContract(f.conn,contract,'activate')).rejects.toMatchObject({status:409})
    f.open.pop()
    await expect(validateTransitionContract(f.conn,contract,'activate')).resolves.toBeDefined()
  })
  it('ignores ordinary contract metadata and invalid JSON',()=>{
    expect(transitionMetadata('{broken')).toBeUndefined()
    expect(transitionMetadata({contractPrintV2:{}})).toBeUndefined()
  })
})
