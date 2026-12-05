-- Owner-run only. Back up before execution; MySQL/MariaDB DDL implicitly commits.
-- Run once before deploying the API/frontend that read these columns.
-- Existing employees default to non-Pocokan; no employment/payroll/history rules change.
ALTER TABLE employees
  ADD COLUMN is_pocokan TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN origin_factory VARCHAR(150) NULL;

-- Read-only verification.
SELECT COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees'
  AND COLUMN_NAME IN ('is_pocokan','origin_factory');
