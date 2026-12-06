import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { employeeEmploymentPoint, employeeJobsPoint, employeeShiftScope } from './employee-operational-point.js'

describe('employee-scoped operational scanner projections', () => {
  let db: DatabaseSync
  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    db.exec(`
      CREATE TABLE employee_employment_histories(id INTEGER,employee_id INTEGER,site_id INTEGER,department_id INTEGER,position_id INTEGER,work_group_id INTEGER,production_module_section_id INTEGER,employee_type_id INTEGER,employee_status_id INTEGER,effective_from TEXT,effective_to TEXT,status TEXT);
      CREATE TABLE employee_shift_assignments(id INTEGER,uid TEXT,employee_id INTEGER,shift_id INTEGER,effective_from TEXT,effective_to TEXT,work_days_json TEXT);
      CREATE TABLE employee_job_assignments(id INTEGER,employee_id INTEGER,production_job_id INTEGER,site_id INTEGER,effective_from TEXT,effective_to TEXT,is_primary INTEGER,status TEXT);
      CREATE TABLE employee_site_assistances(id INTEGER,uid TEXT,employee_id INTEGER,host_site_id INTEGER,shift_id INTEGER,production_module_section_id INTEGER,production_job_id INTEGER,effective_from TEXT,effective_to TEXT,work_days_json TEXT,status TEXT);
      INSERT INTO employee_employment_histories VALUES(10,1,2,5,6,7,20,3,1,'2026-01-01',NULL,'ACTIVE');
      INSERT INTO employee_shift_assignments VALUES(10,'home-shift',1,20,'2026-01-01',NULL,'[1,2,3,4,5]');
      INSERT INTO employee_job_assignments VALUES(10,1,20,2,'2026-01-01',NULL,1,'ACTIVE');
      INSERT INTO employee_site_assistances VALUES(5,'host',1,1,30,40,50,'2026-12-04','2026-12-06','[1,2,3,4,5,6,7]','ACTIVE');
      INSERT INTO employee_site_assistances VALUES(6,'other-employee',99,3,99,99,99,'2026-01-01',NULL,'[1]','ACTIVE');
    `)
  })
  afterEach(() => db.close())
  function readPoint(source: { sql: string; values: SQLInputValue[] }) {
    return db.prepare(`SELECT * FROM ${source.sql} projection`).all(...source.values)
  }
  function shifts() {
    const scope = employeeShiftScope(1)
    const sqlite = scope.sql.replaceAll('GREATEST(', 'MAX(').replaceAll('LEAST(', 'MIN(')
      .replace('DATE_ADD(a.effective_to,INTERVAL 1 DAY)', "DATE(a.effective_to,'+1 day')")
      .replace('DATE_SUB(LEAD(boundary) OVER(PARTITION BY source_id ORDER BY boundary),INTERVAL 1 DAY)', "DATE(LEAD(boundary) OVER(PARTITION BY source_id ORDER BY boundary),'-1 day')")
    return db.prepare(`${sqlite} SELECT * FROM operational_employee_shift_assignments ORDER BY effective_from`).all(...scope.values)
  }

  it.each([
    ['2026-12-03', 2, 20, 20],
    ['2026-12-05', 1, 40, 50],
    ['2026-12-07', 2, 20, 20],
  ])('resolves home/host history and primary job on %s', (date, site, module, job) => {
    expect(readPoint(employeeEmploymentPoint(1, date))).toMatchObject([{ employee_id: 1, site_id: site, production_module_section_id: module, employee_type_id: 3 }])
    expect(readPoint(employeeJobsPoint(1, date))).toMatchObject([{ employee_id: 1, site_id: site, production_job_id: job, is_primary: 1 }])
  })

  it('clips both home boundaries so overnight scans retain the business-date owner', () => {
    expect(shifts()).toMatchObject([
      { employee_id: 1, shift_id: 20, effective_from: '2026-01-01', effective_to: '2026-12-03', source_assignment_id: 10 },
      { employee_id: 1, shift_id: 30, effective_from: '2026-12-04', effective_to: '2026-12-06', source_assignment_id: null },
      { employee_id: 1, shift_id: 20, effective_from: '2026-12-07', effective_to: null, source_assignment_id: 10 },
    ])
  })

  it('keeps weekday JSON intact after removing legacy whitespace with portable SQL', () => {
    const padded = `[${' '.repeat(100)}1,\t2,\r\n3,4,5,6,7]`
    db.prepare('UPDATE employee_shift_assignments SET work_days_json=? WHERE employee_id=1').run(padded)
    expect(shifts().filter(row => row.source_assignment_id === 10).map(row => JSON.parse(String(row.work_days_json))))
      .toEqual([[1,2,3,4,5,6,7],[1,2,3,4,5,6,7]])
  })

  it('keeps open-ended assistance at the host without an invented return segment', () => {
    db.exec('UPDATE employee_site_assistances SET effective_to=NULL WHERE employee_id=1')
    expect(readPoint(employeeEmploymentPoint(1, '2027-02-01'))).toMatchObject([{ site_id: 1 }])
    expect(readPoint(employeeJobsPoint(1, '2027-02-01'))).toMatchObject([{ site_id: 1 }])
    expect(shifts()).toHaveLength(2)
  })

  it('preserves the existing home behavior after cancellation', () => {
    db.exec("UPDATE employee_site_assistances SET status='CANCELLED' WHERE employee_id=1")
    expect(readPoint(employeeEmploymentPoint(1, '2026-12-05'))).toMatchObject([{ site_id: 2 }])
    expect(readPoint(employeeJobsPoint(1, '2026-12-05'))).toMatchObject([{ site_id: 2 }])
    expect(shifts()).toMatchObject([{ shift_id: 20, effective_from: '2026-01-01', effective_to: null }])
  })

  it('does not conceal genuine overlapping employment or job assignments', () => {
    db.exec(`INSERT INTO employee_employment_histories SELECT 11,employee_id,site_id,department_id,position_id,work_group_id,production_module_section_id,employee_type_id,employee_status_id,effective_from,effective_to,status FROM employee_employment_histories WHERE id=10;
      INSERT INTO employee_job_assignments SELECT 11,employee_id,production_job_id,site_id,effective_from,effective_to,is_primary,status FROM employee_job_assignments WHERE id=10`)
    expect(readPoint(employeeEmploymentPoint(1, '2026-12-05'))).toHaveLength(2)
    expect(readPoint(employeeJobsPoint(1, '2026-12-03'))).toHaveLength(2)
  })

  it('retains overlapping host assignments for caller rejection instead of choosing one', () => {
    db.exec("INSERT INTO employee_site_assistances SELECT 7,'overlap',employee_id,host_site_id,shift_id,production_module_section_id,production_job_id,effective_from,effective_to,work_days_json,status FROM employee_site_assistances WHERE id=5")
    expect(readPoint(employeeEmploymentPoint(1, '2026-12-05'))).toHaveLength(2)
    expect(readPoint(employeeJobsPoint(1, '2026-12-05'))).toHaveLength(2)
    expect(shifts().filter(row => row.shift_id === 30)).toHaveLength(2)
  })
})
