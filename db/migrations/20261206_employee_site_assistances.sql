-- Owner-run only. Back up and stop API/cron before applying; deploy all operational consumers together.
-- Additive only: employee master, contracts and historical facts are unchanged.
CREATE TABLE IF NOT EXISTS employee_site_assistances (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 uid CHAR(36) NOT NULL,
 employee_id BIGINT UNSIGNED NOT NULL,
 home_site_id BIGINT UNSIGNED NOT NULL,
 host_site_id BIGINT UNSIGNED NOT NULL,
 shift_id BIGINT UNSIGNED NOT NULL,
 production_module_section_id BIGINT UNSIGNED NOT NULL,
 production_job_id BIGINT UNSIGNED NOT NULL,
 effective_from DATE NOT NULL,
 effective_to DATE NULL,
 work_days_json JSON NOT NULL,
 training_daily_rate DECIMAL(18,2) NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
 notes VARCHAR(500) NULL,
 cancelled_at DATETIME(3) NULL,
 cancelled_by BIGINT UNSIGNED NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 created_by BIGINT UNSIGNED NULL,
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 updated_by BIGINT UNSIGNED NULL,
 UNIQUE KEY uq_employee_site_assistance_uid(uid),
 KEY idx_site_assistance_employee_dates(employee_id,status,effective_from,effective_to),
 KEY idx_site_assistance_host_dates(host_site_id,status,effective_from,effective_to),
 CONSTRAINT chk_site_assistance_dates CHECK(effective_to IS NULL OR effective_to>=effective_from),
 CONSTRAINT chk_site_assistance_sites CHECK(home_site_id<>host_site_id),
 CONSTRAINT chk_site_assistance_training_rate CHECK(training_daily_rate IS NULL OR training_daily_rate>0),
 CONSTRAINT chk_site_assistance_status CHECK(status IN('ACTIVE','CANCELLED')),
 CONSTRAINT fk_site_assistance_employee FOREIGN KEY(employee_id) REFERENCES employees(id),
 CONSTRAINT fk_site_assistance_home FOREIGN KEY(home_site_id) REFERENCES sites(id),
 CONSTRAINT fk_site_assistance_host FOREIGN KEY(host_site_id) REFERENCES sites(id),
 CONSTRAINT fk_site_assistance_shift FOREIGN KEY(shift_id) REFERENCES shifts(id),
 CONSTRAINT fk_site_assistance_module_section FOREIGN KEY(production_module_section_id) REFERENCES production_module_sections(id),
 CONSTRAINT fk_site_assistance_job FOREIGN KEY(production_job_id) REFERENCES production_jobs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Internal date-boundary projections preserve genuine overlapping source histories.
CREATE OR REPLACE SQL SECURITY INVOKER VIEW site_assistance_employment_segments AS
WITH boundaries AS (
 SELECT id source_id,employee_id,effective_from boundary FROM employee_employment_histories
 UNION
 SELECT h.id,h.employee_id,GREATEST(h.effective_from,a.effective_from)
 FROM employee_employment_histories h JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND a.effective_from<=COALESCE(h.effective_to,'9999-12-31') AND COALESCE(a.effective_to,'9999-12-31')>=h.effective_from
 UNION
 SELECT h.id,h.employee_id,DATE_ADD(a.effective_to,INTERVAL 1 DAY)
 FROM employee_employment_histories h JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND a.effective_to IS NOT NULL AND a.effective_to<'9999-12-31' AND a.effective_to>=h.effective_from
 AND a.effective_to<COALESCE(h.effective_to,'9999-12-31')
)
SELECT source_id,employee_id,boundary effective_from,
 DATE_SUB(LEAD(boundary) OVER(PARTITION BY source_id ORDER BY boundary),INTERVAL 1 DAY) segment_end
FROM boundaries;
CREATE OR REPLACE SQL SECURITY INVOKER VIEW site_assistance_shift_segments AS
WITH boundaries AS (
 SELECT id source_id,employee_id,effective_from boundary FROM employee_shift_assignments
 UNION
 SELECT h.id,h.employee_id,GREATEST(h.effective_from,a.effective_from)
 FROM employee_shift_assignments h JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND a.effective_from<=COALESCE(h.effective_to,'9999-12-31') AND COALESCE(a.effective_to,'9999-12-31')>=h.effective_from
 UNION
 SELECT h.id,h.employee_id,DATE_ADD(a.effective_to,INTERVAL 1 DAY)
 FROM employee_shift_assignments h JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND a.effective_to IS NOT NULL AND a.effective_to<'9999-12-31' AND a.effective_to>=h.effective_from
 AND a.effective_to<COALESCE(h.effective_to,'9999-12-31')
)
SELECT source_id,employee_id,boundary effective_from,
 DATE_SUB(LEAD(boundary) OVER(PARTITION BY source_id ORDER BY boundary),INTERVAL 1 DAY) segment_end
FROM boundaries;
CREATE OR REPLACE SQL SECURITY INVOKER VIEW site_assistance_job_segments AS
WITH boundaries AS (
 SELECT id source_id,employee_id,effective_from boundary FROM employee_job_assignments
 UNION
 SELECT h.id,h.employee_id,GREATEST(h.effective_from,a.effective_from)
 FROM employee_job_assignments h JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND a.effective_from<=COALESCE(h.effective_to,'9999-12-31') AND COALESCE(a.effective_to,'9999-12-31')>=h.effective_from
 UNION
 SELECT h.id,h.employee_id,DATE_ADD(a.effective_to,INTERVAL 1 DAY)
 FROM employee_job_assignments h JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND a.effective_to IS NOT NULL AND a.effective_to<'9999-12-31' AND a.effective_to>=h.effective_from
 AND a.effective_to<COALESCE(h.effective_to,'9999-12-31')
)
SELECT source_id,employee_id,boundary effective_from,
 DATE_SUB(LEAD(boundary) OVER(PARTITION BY source_id ORDER BY boundary),INTERVAL 1 DAY) segment_end
FROM boundaries;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW operational_employee_employment_histories AS
SELECT ROW_NUMBER() OVER(ORDER BY h.id,b.effective_from) id,h.id source_history_id,a.id site_assistance_id,
h.uid,
h.employee_id,
COALESCE(a.host_site_id,h.site_id) site_id,
h.department_id,
h.position_id,
h.work_group_id,
COALESCE(a.production_module_section_id,h.production_module_section_id) production_module_section_id,
h.employee_type_id,
h.employee_status_id,
b.effective_from,
CASE WHEN b.segment_end IS NULL THEN h.effective_to WHEN h.effective_to IS NULL THEN b.segment_end ELSE LEAST(h.effective_to,b.segment_end) END effective_to,
h.change_type,
h.reference_number,
h.reason,
h.status,
h.cancelled_at,
h.cancelled_by,
h.cancellation_reason,
h.notes,
h.created_at,
h.created_by,
h.updated_at,
h.updated_by
FROM employee_employment_histories h JOIN site_assistance_employment_segments b ON b.source_id=h.id
LEFT JOIN employee_site_assistances a ON a.employee_id=h.employee_id AND a.status='ACTIVE'
 AND b.effective_from>=a.effective_from AND (a.effective_to IS NULL OR b.effective_from<=a.effective_to);

CREATE OR REPLACE SQL SECURITY INVOKER VIEW operational_employee_shift_assignments AS
SELECT ROW_NUMBER() OVER(ORDER BY projected.source_order,projected.effective_from) id,projected.*
FROM (
 SELECT h.id source_order,h.id source_assignment_id,NULL site_assistance_id,
 h.uid,h.employee_id,h.shift_id,b.effective_from,CASE WHEN b.segment_end IS NULL THEN h.effective_to WHEN h.effective_to IS NULL THEN b.segment_end ELSE LEAST(h.effective_to,b.segment_end) END effective_to,h.work_days_json,h.created_at,h.created_by,h.updated_at,h.updated_by
 FROM employee_shift_assignments h JOIN site_assistance_shift_segments b ON b.source_id=h.id
 WHERE NOT EXISTS(SELECT 1 FROM employee_site_assistances a WHERE a.employee_id=h.employee_id AND a.status='ACTIVE' AND b.effective_from>=a.effective_from AND (a.effective_to IS NULL OR b.effective_from<=a.effective_to))
 UNION ALL
 SELECT -a.id source_order,NULL source_assignment_id,a.id site_assistance_id,
 a.uid,a.employee_id,a.shift_id shift_id,a.effective_from,a.effective_to,a.work_days_json work_days_json,a.created_at,a.created_by,a.updated_at,a.updated_by
 FROM employee_site_assistances a WHERE a.status='ACTIVE'
) projected;
-- Payroll population includes home only for recurring components; work facts remain operational/site-scoped.
CREATE OR REPLACE SQL SECURITY INVOKER VIEW payroll_employee_snapshot_histories AS
SELECT ROW_NUMBER() OVER(ORDER BY projected.source_history_id,projected.site_id,projected.effective_from) id,projected.*
FROM (
 SELECT h.id source_history_id,NULL site_assistance_id,h.uid,h.employee_id,h.site_id,h.department_id,h.position_id,h.work_group_id,h.production_module_section_id,h.employee_type_id,h.employee_status_id,h.effective_from,h.effective_to,h.change_type,h.reference_number,h.reason,h.status,h.cancelled_at,h.cancelled_by,h.cancellation_reason,h.notes,h.created_at,h.created_by,h.updated_at,h.updated_by
 FROM employee_employment_histories h
 UNION ALL
 SELECT h.source_history_id,h.site_assistance_id,h.uid,h.employee_id,h.site_id,h.department_id,h.position_id,h.work_group_id,h.production_module_section_id,h.employee_type_id,h.employee_status_id,h.effective_from,h.effective_to,h.change_type,h.reference_number,h.reason,h.status,h.cancelled_at,h.cancelled_by,h.cancellation_reason,h.notes,h.created_at,h.created_by,h.updated_at,h.updated_by
 FROM operational_employee_employment_histories h WHERE h.site_assistance_id IS NOT NULL
) projected;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW operational_employee_job_assignments AS
SELECT ROW_NUMBER() OVER(ORDER BY projected.source_order,projected.effective_from) id,projected.*
FROM (
 SELECT h.id source_order,h.id source_assignment_id,NULL site_assistance_id,
 h.uid,h.employee_id,h.production_job_id,h.site_id,b.effective_from,CASE WHEN b.segment_end IS NULL THEN h.effective_to WHEN h.effective_to IS NULL THEN b.segment_end ELSE LEAST(h.effective_to,b.segment_end) END effective_to,h.is_primary,h.status,h.created_at,h.created_by,h.updated_at,h.updated_by
 FROM employee_job_assignments h JOIN site_assistance_job_segments b ON b.source_id=h.id
 WHERE NOT EXISTS(SELECT 1 FROM employee_site_assistances a WHERE a.employee_id=h.employee_id AND a.status='ACTIVE' AND b.effective_from>=a.effective_from AND (a.effective_to IS NULL OR b.effective_from<=a.effective_to))
 UNION ALL
 SELECT -a.id source_order,NULL source_assignment_id,a.id site_assistance_id,
 a.uid,a.employee_id,a.production_job_id production_job_id,a.host_site_id site_id,a.effective_from,a.effective_to,1 is_primary,'ACTIVE' status,a.created_at,a.created_by,a.updated_at,a.updated_by
 FROM employee_site_assistances a WHERE a.status='ACTIVE'
) projected;

