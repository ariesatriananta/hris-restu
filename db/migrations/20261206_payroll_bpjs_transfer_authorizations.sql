-- OWNER RUN: backup and stop API/cron first. Run after site assistance migration.
CREATE TABLE IF NOT EXISTS payroll_bpjs_transfer_authorizations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  contribution_month DATE NOT NULL,
  home_site_id BIGINT UNSIGNED NOT NULL,
  target_site_id BIGINT UNSIGNED NOT NULL,
  target_payroll_period_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bpjs_transfer_uid (uid),
  UNIQUE KEY uq_bpjs_transfer_employee_month (employee_id,contribution_month),
  CONSTRAINT fk_bpjs_transfer_employee FOREIGN KEY (employee_id) REFERENCES employees(id),
  CONSTRAINT fk_bpjs_transfer_home FOREIGN KEY (home_site_id) REFERENCES sites(id),
  CONSTRAINT fk_bpjs_transfer_target FOREIGN KEY (target_site_id) REFERENCES sites(id),
  CONSTRAINT fk_bpjs_transfer_period FOREIGN KEY (target_payroll_period_id) REFERENCES payroll_periods(id),
  CONSTRAINT fk_bpjs_transfer_user FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_bpjs_transfer_month CHECK (DAY(contribution_month)=1),
  CONSTRAINT chk_bpjs_transfer_site CHECK (home_site_id<>target_site_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Retain source rate FK for permanent placement; host Training uses an assistance snapshot.
ALTER TABLE payroll_time_details MODIFY COLUMN employee_daily_rate_history_id BIGINT UNSIGNED NULL;

DELIMITER $$
DROP PROCEDURE IF EXISTS _add_payroll_assistance_fk$$
CREATE PROCEDURE _add_payroll_assistance_fk()
BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='payroll_time_details' AND COLUMN_NAME='site_assistance_id') THEN
   ALTER TABLE payroll_time_details ADD COLUMN site_assistance_id BIGINT UNSIGNED NULL;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
   WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='payroll_time_details' AND CONSTRAINT_NAME='fk_payroll_time_assistance') THEN
   ALTER TABLE payroll_time_details ADD CONSTRAINT fk_payroll_time_assistance
     FOREIGN KEY (site_assistance_id) REFERENCES employee_site_assistances(id) ON UPDATE CASCADE ON DELETE RESTRICT;
 END IF;
END$$
CALL _add_payroll_assistance_fk()$$
DROP PROCEDURE _add_payroll_assistance_fk$$
DELIMITER ;
