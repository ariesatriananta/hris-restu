-- OWNER-RUN ONLY. Back up first, stop API/writers/cron, select target database explicitly.
-- Deploy all identity-aware writers together AFTER this migration; old API is unsafe afterwards.
-- MySQL/MariaDB DDL implicitly commits. On failure keep writers stopped, inspect and rerun.
-- This script is resumable; it never deletes employee/history data or releases identifier claims.
-- Set both variables to 1 only after completing the stated operational checks.
SET @employee_rehire_backup_confirmed=COALESCE(@employee_rehire_backup_confirmed,0);
SET @employee_rehire_writers_stopped=COALESCE(@employee_rehire_writers_stopped,0);

DELIMITER $$
DROP PROCEDURE IF EXISTS _migrate_employee_rehire$$
CREATE PROCEDURE _migrate_employee_rehire()
BEGIN
  IF DATABASE() IS NULL OR COALESCE(@employee_rehire_backup_confirmed,0)<>1
      OR COALESCE(@employee_rehire_writers_stopped,0)<>1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Select target database, confirm backup and stop all writers before migration.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND COLUMN_NAME='identity_uid') THEN
    ALTER TABLE employees ADD COLUMN identity_uid CHAR(36) NULL,
      ADD KEY idx_employees_identity(identity_uid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND COLUMN_NAME='previous_employee_id') THEN
    ALTER TABLE employees ADD COLUMN previous_employee_id BIGINT UNSIGNED NULL,
      ADD UNIQUE KEY uq_employees_previous(previous_employee_id),
      ADD CONSTRAINT fk_employees_previous FOREIGN KEY(previous_employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT;
  END IF;
  CREATE TABLE IF NOT EXISTS employee_identity_keys (
    kind ENUM('NIK','EMAIL') NOT NULL,
    value VARCHAR(191) NOT NULL,
    identity_uid CHAR(36) NOT NULL,
    UNIQUE KEY uq_employee_identity_key(kind,value),
    KEY idx_employee_identity_keys_identity(identity_uid)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

  -- Normalization can expose conflicts that the old unique columns did not catch.
  IF EXISTS (
    SELECT 1 FROM employees WHERE NULLIF(TRIM(national_id_number),'') IS NOT NULL
    GROUP BY TRIM(national_id_number) HAVING COUNT(DISTINCT COALESCE(identity_uid,uid))>1
  ) OR EXISTS (
    SELECT 1 FROM employees WHERE NULLIF(TRIM(email),'') IS NOT NULL
    GROUP BY LOWER(TRIM(email)) HAVING COUNT(DISTINCT COALESCE(identity_uid,uid))>1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Conflicting normalized identifiers. Review privately before continuing; old unique indexes retained.';
  END IF;
  INSERT INTO employee_identity_keys(kind,value,identity_uid)
    SELECT DISTINCT 'NIK',TRIM(national_id_number),COALESCE(identity_uid,uid)
    FROM employees WHERE NULLIF(TRIM(national_id_number),'') IS NOT NULL
    ON DUPLICATE KEY UPDATE identity_uid=employee_identity_keys.identity_uid;
  INSERT INTO employee_identity_keys(kind,value,identity_uid)
    SELECT DISTINCT 'EMAIL',LOWER(TRIM(email)),COALESCE(identity_uid,uid)
    FROM employees WHERE NULLIF(TRIM(email),'') IS NOT NULL
    ON DUPLICATE KEY UPDATE identity_uid=employee_identity_keys.identity_uid;
  -- Do not remove uniqueness until every existing employee's identifiers are owned correctly.
  IF EXISTS (
    SELECT 1 FROM employees e LEFT JOIN employee_identity_keys k ON k.kind='NIK' AND k.value=TRIM(e.national_id_number)
    WHERE NULLIF(TRIM(e.national_id_number),'') IS NOT NULL AND (k.identity_uid IS NULL OR k.identity_uid<>COALESCE(e.identity_uid,e.uid))
  ) OR EXISTS (
    SELECT 1 FROM employees e LEFT JOIN employee_identity_keys k ON k.kind='EMAIL' AND k.value=LOWER(TRIM(e.email))
    WHERE NULLIF(TRIM(e.email),'') IS NOT NULL AND (k.identity_uid IS NULL OR k.identity_uid<>COALESCE(e.identity_uid,e.uid))
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Identifier ownership verification failed; old unique indexes retained.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND INDEX_NAME='idx_employees_email') THEN
    ALTER TABLE employees ADD KEY idx_employees_email(email);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND INDEX_NAME='idx_employees_national_id') THEN
    ALTER TABLE employees ADD KEY idx_employees_national_id(national_id_number);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND INDEX_NAME='uq_employees_email') THEN
    ALTER TABLE employees DROP INDEX uq_employees_email;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND INDEX_NAME='uq_employees_national_id') THEN
    ALTER TABLE employees DROP INDEX uq_employees_national_id;
  END IF;
END$$
CALL _migrate_employee_rehire()$$
DROP PROCEDURE _migrate_employee_rehire$$
DELIMITER ;

-- Verification exposes counts only, never personal data.
SELECT kind,COUNT(*) claimed_identifiers FROM employee_identity_keys GROUP BY kind;
