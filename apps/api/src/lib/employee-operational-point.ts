/** Indexed projections for scanner requests concerning one employee/date.
 * Global operational views remain the source for range reports. These readers
 * preserve overlapping source rows and never expose their temporary IDs to writes.
 */
export function employeeEmploymentPoint(employeeId: number, date: string) {
  return {
    sql: `(SELECT h.id,h.employee_id,COALESCE(a.host_site_id,h.site_id) site_id,
      h.department_id,h.position_id,h.work_group_id,
      COALESCE(a.production_module_section_id,h.production_module_section_id) production_module_section_id,
      h.employee_type_id,h.employee_status_id,h.effective_from,h.effective_to,h.status
      FROM employee_employment_histories h
      LEFT JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
        AND a.effective_from<=? AND (a.effective_to IS NULL OR a.effective_to>=?)
      WHERE h.employee_id=? AND h.effective_from<=?
        AND (h.effective_to IS NULL OR h.effective_to>=?))`,
    values: [date, date, employeeId, date, date],
  }
}

export function employeeJobsPoint(employeeId: number, date: string) {
  return {
    sql: `(SELECT h.id,h.employee_id,h.production_job_id,h.site_id,
      h.effective_from,h.effective_to,h.is_primary,h.status
      FROM employee_job_assignments h WHERE h.employee_id=? AND h.effective_from<=?
        AND (h.effective_to IS NULL OR h.effective_to>=?)
        AND NOT EXISTS(SELECT 1 FROM employee_site_assistances a
          WHERE a.employee_id=h.employee_id AND a.status='ACTIVE'
            AND a.effective_from<=? AND (a.effective_to IS NULL OR a.effective_to>=?))
      UNION ALL SELECT -a.id,a.employee_id,a.production_job_id,a.host_site_id,
        a.effective_from,a.effective_to,1,'ACTIVE'
      FROM employee_site_assistances a WHERE a.employee_id=? AND a.status='ACTIVE'
        AND a.effective_from<=? AND (a.effective_to IS NULL OR a.effective_to>=?))`,
    values: [employeeId, date, date, date, date, employeeId, date, date],
  }
}

/** Retain complete interval boundaries for clock-in/out across midnight.
 * Filter the two physical tables before windowing; a global ROW_NUMBER view
 * would materialize everybody's shift history for every barcode scan.
 * ISO weekday arrays contain at most seven unique numbers. Compact bounded
 * text keeps MariaDB's UNION/window temporary tables in memory rather than disk.
 */
export function employeeShiftScope(employeeId: number) {
  return {
    sql: `WITH scoped_shifts AS (
      SELECT id,uid,employee_id,shift_id,effective_from,effective_to,
        CAST(REPLACE(REPLACE(REPLACE(REPLACE(work_days_json,' ',''),CHAR(9),''),CHAR(10),''),CHAR(13),'') AS CHAR(64)) work_days_json
      FROM employee_shift_assignments WHERE employee_id=?
    ), scoped_assistances AS (
      SELECT id,uid,employee_id,shift_id,effective_from,effective_to,
        CAST(REPLACE(REPLACE(REPLACE(REPLACE(work_days_json,' ',''),CHAR(9),''),CHAR(10),''),CHAR(13),'') AS CHAR(64)) work_days_json
      FROM employee_site_assistances WHERE employee_id=? AND status='ACTIVE'
    ), scoped_boundaries AS (
      SELECT id source_id,employee_id,effective_from boundary FROM scoped_shifts
      UNION SELECT h.id,h.employee_id,GREATEST(h.effective_from,a.effective_from)
        FROM scoped_shifts h JOIN scoped_assistances a
          ON a.effective_from<=COALESCE(h.effective_to,'9999-12-31')
         AND COALESCE(a.effective_to,'9999-12-31')>=h.effective_from
      UNION SELECT h.id,h.employee_id,DATE_ADD(a.effective_to,INTERVAL 1 DAY)
        FROM scoped_shifts h JOIN scoped_assistances a
          ON a.effective_to IS NOT NULL AND a.effective_to<'9999-12-31'
         AND a.effective_to>=h.effective_from
         AND a.effective_to<COALESCE(h.effective_to,'9999-12-31')
    ), scoped_segments AS (
      SELECT source_id,employee_id,boundary effective_from,
        DATE_SUB(LEAD(boundary) OVER(PARTITION BY source_id ORDER BY boundary),INTERVAL 1 DAY) segment_end
      FROM scoped_boundaries
    ), operational_employee_shift_assignments AS (
      SELECT ROW_NUMBER() OVER(ORDER BY projected.source_order,projected.effective_from) id,projected.*
      FROM (
        SELECT h.id source_order,h.id source_assignment_id,NULL site_assistance_id,
          h.uid,h.employee_id,h.shift_id,b.effective_from,
          CASE WHEN b.segment_end IS NULL THEN h.effective_to
            WHEN h.effective_to IS NULL THEN b.segment_end
            ELSE LEAST(h.effective_to,b.segment_end) END effective_to,
          h.work_days_json
        FROM scoped_shifts h JOIN scoped_segments b ON b.source_id=h.id
        WHERE NOT EXISTS(SELECT 1 FROM scoped_assistances a
          WHERE b.effective_from>=a.effective_from
            AND (a.effective_to IS NULL OR b.effective_from<=a.effective_to))
        UNION ALL SELECT -a.id,NULL,a.id,a.uid,a.employee_id,a.shift_id,
          a.effective_from,a.effective_to,a.work_days_json
        FROM scoped_assistances a
      ) projected
    )`,
    values: [employeeId, employeeId],
  }
}
