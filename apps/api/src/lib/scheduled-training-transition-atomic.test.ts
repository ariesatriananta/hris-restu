import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mocks=vi.hoisted(()=>({query:vi.fn(),execute:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()}))
vi.mock('../db.js',()=>({pool:{getConnection:async()=>mocks}}))
vi.mock('./audit.js',()=>({writeAudit:vi.fn(),writeSystemAudit:vi.fn()}))
vi.mock('./production-assignment-lifecycle.js',()=>({reconcileProductionAssignmentsAtEmploymentBoundary:vi.fn(),continuePrimaryProductionAssignmentAfterRenewal:vi.fn()}))
vi.mock('./shift-assignment-lifecycle.js',()=>({continueShiftAssignmentAfterRenewal:vi.fn()}))
import { applyScheduledMutation, retryScheduledMutation } from './scheduled-mutations.js'
import { activateContractsBatch, transitionContract } from './contract-lifecycle.js'

describe('atomic scheduled Training to Borongan activation',()=>{
  afterEach(()=>vi.useRealTimers())
  let missingRate=false
  const meta={version:1,mutationUid:'mutation-demo',sourceContractUid:'training-demo',effectiveFrom:'2026-12-07',baseHistoryId:20,
    targetSiteId:1,targetTypeId:2,targetPositionId:3,targetDepartmentId:4,targetWorkGroupId:null,targetProductionModuleSectionId:5}
  const schedule={id:30,uid:'mutation-demo',mutationUid:'mutation-demo',employee_id:1,base_history_id:20,status:'SCHEDULED',
    effectiveFrom:'2026-12-07',target_site_id:1,siteId:1,currentSiteId:1,site:'JEPARA',
    current_employee_type:'TRAINING',target_employee_type:'BORONGAN',currentEmployeeType:'TRAINING',employeeType:'BORONGAN',
    target_employee_type_id:2,target_position_id:3,target_department_id:4,target_work_group_id:null,target_production_module_section_id:5}
  const contract={id:11,uid:'pkwt-demo',employee_id:1,status:'SCHEDULED',contractType:'PKWT',employeeType:'TRAINING',site:'JEPARA',siteId:1,
    contractStartDate:'2026-12-07',contractEndDate:'2027-12-06',terms_json:{scheduledTrainingTransition:meta}}
  beforeEach(()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-07T02:00:00Z'));vi.resetAllMocks();missingRate=false
    mocks.execute.mockImplementation(async(sql:string,params:unknown[])=>{
      expect((sql.match(/\?/g)??[]).length).toBe(params.length)
      if(sql.startsWith('INSERT INTO employee_employment_histories')){
        const columns=sql.slice(sql.indexOf('(')+1,sql.indexOf(')')).split(',')
        expect(columns).toHaveLength(16)
        expect(params).toHaveLength(columns.length)
      }
      return [{affectedRows:1}]
    })
    mocks.query.mockImplementation(async(sql:string)=>{
      if (sql === 'SELECT id FROM employees WHERE id=? FOR UPDATE') return [[{ id: 1 }]]
      if (sql.includes('SELECT uid FROM employee_site_assistances')) return [[]]
      if(sql.includes('SELECT c.*'))return [[{...contract}]]
      if(sql.includes('SELECT c.id,c.uid,c.employee_id,c.contract_number,c.status')){
        const selected={...contract,employee_uid:'employee-demo',contract_number:'PKWT-DEMO'}
        if(!sql.includes('c.terms_json'))delete (selected as Partial<typeof selected>).terms_json
        return [[selected]]
      }
      if(sql.includes('SELECT sm.*'))return [[{...schedule}]]
      if(sql.includes("SELECT uid FROM employee_contracts WHERE employee_id=? AND status='SCHEDULED'"))return [[{uid:contract.uid}]]
      if(sql.includes("ct.code='TRAINING'"))return [[{id:10,uid:'training-demo',status:'ACTIVE',endDate:'2026-12-06'}]]
      if(sql.includes("c.status IN ('DRAFT','SCHEDULED','ACTIVE')"))return [[
        {id:10,uid:'training-demo',status:'ACTIVE',contractType:'TRAINING'},
        {...contract,termsJson:contract.terms_json}]]
      if(sql.includes('SELECT id,uid,status'))return [[{id:10,uid:'training-demo',status:'ACTIVE'}]]
      if(sql.includes('s.is_active siteActive'))return [[{siteActive:1,typeActive:1,positionActive:1,departmentActive:1,mappingActive:1,moduleActive:1,sectionActive:1,mappingSiteId:1}]]
      if(sql.includes('SELECT id,employee_status_id employeeStatusId'))return [[{id:20,employeeStatusId:1}]]
      if(sql.includes('SELECT history.site_id siteId'))return [[{siteId:1,allowsAttendance:1,allowsProduction:1,payrollBasis:'PIECE_RATE'}]]
      if(sql.includes('FROM employee_shift_assignments'))return [[{id:40}]]
      if(sql.includes('FROM employee_job_assignments'))return [[{id:50,jobId:5}]]
      if(sql.includes('FROM production_job_rates'))return [missingRate?[]:[{id:60}]]
      if(sql.includes('SELECT e.employee_number'))return [[{employeeNumber:'DEMO-1'}]]
      if(sql.includes('SELECT e.id,s.code currentStatus'))return [[{id:1,currentStatus:'ACTIVE',current_site_id:1,employee_type_id:2}]]
      if(sql.includes('SELECT id FROM employee_statuses'))return [[{id:1}]]
      if(sql.includes("effective_to IS NULL FOR UPDATE"))return [[{id:21,effectiveFrom:'2026-12-07'}]]
      if(sql.includes('scheduled_employee_status_changes') || sql.includes('FROM audit_logs audit') || sql.includes('FROM employee_contracts source') ||
        sql.includes('effective_from>?') || sql.includes('SELECT id,contract_number contractNumber') || sql.includes('AND id<>?'))return [[]]
      throw Error(`Unhandled test SQL: ${sql}`)
    })
  })
  it('expires Training, applies mutation and activates PKWT with exactly one commit',async()=>{
    await expect(applyScheduledMutation(schedule.uid)).resolves.toEqual({status:'APPLIED',uid:schedule.uid})
    expect(mocks.beginTransaction).toHaveBeenCalledOnce();expect(mocks.commit).toHaveBeenCalledOnce()
    const calls=mocks.execute.mock.calls
    const expired=calls.findIndex(([sql])=>sql.includes("status='EXPIRED'"))
    const mutated=calls.findIndex(([sql])=>sql.includes('UPDATE employees SET employee_type_id'))
    const activated=calls.findIndex(([sql,values])=>sql.includes('UPDATE employee_contracts SET status=?') && values[0]==='ACTIVE')
    expect(expired).toBeGreaterThanOrEqual(0);expect(mutated).toBeGreaterThan(expired);expect(activated).toBeGreaterThan(mutated)
    expect(mocks.rollback).not.toHaveBeenCalled()
  })
  it('rolls back the complete transition if the Borongan rate is missing',async()=>{
    missingRate=true
    await expect(applyScheduledMutation(schedule.uid)).rejects.toThrow('tarif pekerjaan aktif')
    expect(mocks.execute.mock.calls.some(([sql])=>sql.includes('UPDATE employees SET employee_type_id'))).toBe(true)
    expect(mocks.rollback).toHaveBeenCalledOnce();expect(mocks.commit).not.toHaveBeenCalled()
    expect(mocks.execute.mock.calls.some(([sql,values])=>sql.includes('UPDATE employee_contracts SET status=?') && values[0]==='ACTIVE')).toBe(false)
  })
  it('does not apply the mutation or expire Training before the effective day',async()=>{
    vi.setSystemTime(new Date('2026-12-05T02:00:00Z'))
    await expect(transitionContract(contract.uid,'activate',{})).rejects.toThrow('belum dapat diaktifkan')
    expect(mocks.execute).not.toHaveBeenCalled();expect(mocks.rollback).toHaveBeenCalledOnce()
  })
  it('rechecks both site scopes under the retry lock before resetting FAILED',async()=>{
    mocks.query.mockResolvedValueOnce([[{status:'FAILED',effectiveFrom:'2026-12-07',site:'JEPARA',targetSite:'KLATEN'}]])
    const auth={id:1,uid:'demo-user',name:'Demo',email:null,roles:['HR_OFFICER'],permissions:[],siteAccess:['JEPARA']}
    await expect(retryScheduledMutation(schedule.uid,auth)).rejects.toMatchObject({status:403})
    expect(mocks.query.mock.calls[0][0]).toContain('FOR UPDATE')
    expect(mocks.execute).not.toHaveBeenCalled();expect(mocks.commit).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })
  it('loads transition metadata for batch activation and applies the same atomic path',async()=>{
    const auth={id:1,uid:'demo-user',name:'Demo',email:null,roles:['HR_OFFICER'],permissions:[],siteAccess:['JEPARA']}
    await expect(activateContractsBatch([contract.uid],auth)).resolves.toMatchObject({activated:[{uid:contract.uid}]})
    expect(mocks.query.mock.calls[0][0]).toContain('c.terms_json')
    expect(mocks.execute.mock.calls.some(([sql])=>sql.includes("status='EXPIRED'"))).toBe(true)
    expect(mocks.execute.mock.calls.some(([sql])=>sql.includes("status='APPLIED'"))).toBe(true)
    expect(mocks.execute.mock.calls.some(([sql])=>sql.includes("SET status='ACTIVE'"))).toBe(true)
    expect(mocks.commit).toHaveBeenCalledOnce();expect(mocks.rollback).not.toHaveBeenCalled()
  })
})
