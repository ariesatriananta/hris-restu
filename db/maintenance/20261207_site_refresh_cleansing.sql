-- OWNER-RUN ONLY. One file, run separately for SEMARANG then JEPARA.
-- Clears employees, recruitment and operational data of ONE selected site.
-- Preserves other sites, all masters/config/users/files/R2, sequences, audit/cron.
-- Cross-site histories, rehire links, assistance, payroll or production links STOP.
-- Never run automatically. MariaDB 10.4+/MySQL 8+, CREATE ROUTINE required.
-- 1. Set exact database and site. Run WHOLE FILE as SCRIPT in PREVIEW.
-- 2. Copy planned_delete_rows from preview into expected_delete_rows.
-- 3. Back up full DB; stop ALL API/public recruitment/writers/workers/cron.
-- 4. Set confirmations=1, mode=EXECUTE; run WHOLE FILE once for that site.
-- 5. For the other site: change site, reset mode=PREVIEW and expected count=NULL.
-- A per-site audit marker prevents resetting newly imported data a second time.
-- No TRUNCATE, FK disabling, persistent schema changes, sequence resets or R2 calls.
-- PREVIEW creates/drops only helper routine and temporary tables, no app data writes.
SET @site_refresh_database='ISI_NAMA_DATABASE_TARGET';
SET @site_refresh_site='SEMARANG'; -- SEMARANG or JEPARA only
SET @site_refresh_mode='PREVIEW'; -- PREVIEW or EXECUTE
SET @site_refresh_expected_delete_rows=NULL;
SET @site_refresh_backup_confirmed=0;
SET @site_refresh_writers_stopped=0;

DELIMITER $$
DROP PROCEDURE IF EXISTS owner_site_refresh_20261207$$
CREATE PROCEDURE owner_site_refresh_20261207(
 IN p_database VARCHAR(64), IN p_site VARCHAR(20), IN p_mode VARCHAR(10),
 IN p_expected BIGINT, IN p_backup INT, IN p_stopped INT
)
SQL SECURITY INVOKER
main: BEGIN
 DECLARE v_site BIGINT;
 DECLARE v_bad BIGINT DEFAULT 0;
 DECLARE v_changed BIGINT DEFAULT 0;
 DECLARE v_round INT DEFAULT 0;
 DECLARE v_i INT;
 DECLARE v_max INT;
 DECLARE v_total BIGINT;
 DECLARE v_registry BIGINT DEFAULT 0;
 DECLARE v_table VARCHAR(64);
 DECLARE v_child VARCHAR(64);
 DECLARE v_column VARCHAR(64);
 DECLARE v_parent VARCHAR(64);
 DECLARE v_marker VARCHAR(36);
 DECLARE v_timezone VARCHAR(64);
 DECLARE v_safe INT;
 DECLARE v_tx INT DEFAULT 0;
 DECLARE v_lock INT DEFAULT 0;
 DECLARE v_lock_name VARCHAR(64);
 DECLARE v_message VARCHAR(128);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION
 BEGIN
   IF v_tx=1 THEN ROLLBACK; END IF;
   SET SESSION SQL_SAFE_UPDATES=v_safe;
   SET SESSION time_zone=v_timezone;
   IF v_lock=1 THEN DO RELEASE_LOCK(v_lock_name); END IF;
   RESIGNAL;
 END;
 SET v_safe=@@SESSION.SQL_SAFE_UPDATES;
 SET v_timezone=@@SESSION.time_zone;
 IF DATABASE() IS NULL OR p_database IS NULL OR BINARY DATABASE()<>BINARY p_database
    OR p_database='ISI_NAMA_DATABASE_TARGET' THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: isi nama database target sesuai database terpilih.';
 END IF;
 IF p_site IS NULL OR BINARY p_site NOT IN ('SEMARANG','JEPARA')
    OR p_mode IS NULL OR BINARY p_mode NOT IN ('PREVIEW','EXECUTE') THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: site SEMARANG/JEPARA; mode PREVIEW/EXECUTE.';
 END IF;
 IF @@SESSION.FOREIGN_KEY_CHECKS<>1 OR @@SESSION.AUTOCOMMIT<>1 THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: koneksi baru, autocommit=1, FK checks=1, tanpa transaksi aktif.';
 END IF;
 IF p_mode='EXECUTE' AND (COALESCE(p_backup,0)<>1 OR COALESCE(p_stopped,0)<>1 OR p_expected IS NULL) THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: backup, hentikan seluruh writer/cron, isi jumlah hasil PREVIEW.';
 END IF;
 SELECT COUNT(*),MAX(id) INTO v_bad,v_site FROM sites WHERE BINARY code=BINARY p_site;
 IF v_bad<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: site target tidak ditemukan/ambigu.'; END IF;
 SET v_marker=IF(p_site='SEMARANG','67df3e84-8b67-43ac-923e-f4abf1111207','67df3e84-8b67-43ac-923e-f4abf2221207');
 IF EXISTS(SELECT 1 FROM audit_logs WHERE record_uid=v_marker AND module='SYSTEM' AND action='OTHER') THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: cleansing site ini sudah committed. Jangan hapus hasil import baru.';
 END IF;
 SET v_lock_name=CONCAT('site-refresh:',LEFT(SHA2(DATABASE(),256),40));
 SELECT GET_LOCK(v_lock_name,0) INTO v_lock;
 IF COALESCE(v_lock,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: cleansing lain sedang berjalan.'; END IF;
 SET SESSION SQL_SAFE_UPDATES=0;
 SET SESSION time_zone='+00:00';

 DROP TEMPORARY TABLE IF EXISTS _sr_plan;
 CREATE TEMPORARY TABLE _sr_plan(
   table_name VARCHAR(64) PRIMARY KEY, before_count BIGINT DEFAULT 0,
   delete_count BIGINT DEFAULT 0, after_count BIGINT NULL, done INT DEFAULT 0
 ) ENGINE=InnoDB;
 INSERT INTO _sr_plan(table_name) VALUES
    ('payroll_workflow_actions'),
    ('payroll_output_audits'),
    ('payroll_approvals'),
    ('payroll_production_rate_details'),
    ('payroll_production_details'),
    ('payroll_training_production_details'),
    ('payroll_time_details'),
    ('payroll_monthly_daily_details'),
    ('payroll_monthly_summaries'),
    ('payroll_attendance_summaries'),
    ('payroll_employee_bpjs_details'),
    ('payroll_employee_component_details'),
    ('payroll_bpjs_monthly_settlements'),
    ('payroll_employee_results'),
    ('payroll_period_manual_component_revisions'),
    ('payroll_period_manual_components'),
    ('payroll_period_policy_snapshots'),
    ('payroll_period_company_snapshots'),
    ('payroll_runs'),
    ('payroll_periods'),
    ('production_transaction_qc_defects'),
    ('production_transaction_qc'),
    ('production_transaction_revisions'),
    ('production_transaction_pairs'),
    ('production_transaction_rate_details'),
    ('production_transactions'),
    ('attendance_classification_details'),
    ('attendance_classification_requests'),
    ('attendance_corrections'),
    ('attendance_scan_events'),
    ('attendance_records'),
    ('attendance_daily_finalization_runs'),
    ('recruitment_status_events'),
    ('recruitment_candidate_files'),
    ('recruitment_candidates'),
    ('generated_documents'),
    ('employee_contract_lifecycle_events'),
    ('scheduled_employee_status_changes'),
    ('scheduled_employee_mutations'),
    ('employee_contracts'),
    ('employee_employment_histories'),
    ('employee_job_assignment_revisions'),
    ('employee_job_assignments'),
    ('employee_salary_history_revisions'),
    ('employee_daily_rate_revisions'),
    ('employee_bpjs_enrollment_revisions'),
    ('employee_salary_histories'),
    ('employee_daily_rate_histories'),
    ('employee_bpjs_enrollments'),
    ('employee_shift_assignments'),
    ('employee_payroll_components'),
    ('employee_documents'),
    ('employees'),
    ('employee_site_assistances'),
    ('payroll_bpjs_transfer_authorizations');
 -- New additive modules may not yet be deployed. All pre-existing tables are mandatory.
 DELETE p FROM _sr_plan p LEFT JOIN information_schema.TABLES t
   ON t.TABLE_SCHEMA=DATABASE() AND t.TABLE_NAME=p.table_name
   WHERE t.TABLE_NAME IS NULL AND p.table_name IN ('employee_site_assistances','payroll_bpjs_transfer_authorizations');
 SELECT COUNT(*) INTO v_bad FROM _sr_plan p LEFT JOIN information_schema.TABLES t
   ON t.TABLE_SCHEMA=DATABASE() AND t.TABLE_NAME=p.table_name
   WHERE t.TABLE_NAME IS NULL OR t.TABLE_TYPE<>'BASE TABLE' OR t.ENGINE<>'InnoDB';
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: inventory tabel tidak cocok/InnoDB tidak tersedia.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='audit_logs' AND ENGINE='InnoDB') THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: audit_logs harus InnoDB.';
 END IF;
 SELECT COUNT(*) INTO v_bad FROM _sr_plan p WHERE NOT EXISTS(
   SELECT 1 FROM information_schema.COLUMNS c WHERE c.TABLE_SCHEMA=DATABASE() AND c.TABLE_NAME=p.table_name AND c.COLUMN_NAME='id');
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: tabel operasional tanpa ID; review schema.'; END IF;
 SELECT COUNT(*) INTO v_bad FROM information_schema.TRIGGERS t WHERE t.TRIGGER_SCHEMA=DATABASE() AND (
   (t.EVENT_MANIPULATION='DELETE' AND (EXISTS(SELECT 1 FROM _sr_plan p WHERE p.table_name=t.EVENT_OBJECT_TABLE) OR t.EVENT_OBJECT_TABLE='employee_identity_keys'))
   OR (t.EVENT_MANIPULATION='UPDATE' AND t.EVENT_OBJECT_TABLE IN ('employees','payroll_periods')
     -- Some deployed schemas use a trigger instead of a generated barcode column.
     -- Allow only this exact assignment, never a trigger name alone or a BEGIN block.
     AND NOT (t.EVENT_OBJECT_TABLE='employees' AND t.ACTION_TIMING='BEFORE'
       AND BINARY t.TRIGGER_NAME=BINARY 'trg_employees_barcode_bu'
       AND BINARY LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
         TRIM(TRAILING ';' FROM TRIM(t.ACTION_STATEMENT)),
         '`',''),' ',''),CHAR(9),''),CHAR(10),''),CHAR(13),''))
         =BINARY 'setnew.barcode=new.employee_number'))
   OR (t.EVENT_MANIPULATION='INSERT' AND t.EVENT_OBJECT_TABLE='audit_logs'));
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: ada trigger pada tabel target/audit; review manual.'; END IF;

 DROP TEMPORARY TABLE IF EXISTS _sr_fk;
 CREATE TEMPORARY TABLE _sr_fk(id INT AUTO_INCREMENT PRIMARY KEY,child_table VARCHAR(64),child_column VARCHAR(64),parent_table VARCHAR(64)) ENGINE=InnoDB;
 -- Fail closed on new incoming dependencies, including CASCADE/SET NULL.
 SELECT COUNT(*) INTO v_bad FROM information_schema.KEY_COLUMN_USAGE k
   JOIN _sr_plan p ON p.table_name=k.REFERENCED_TABLE_NAME
   WHERE k.REFERENCED_TABLE_SCHEMA=DATABASE() AND k.TABLE_SCHEMA<>DATABASE();
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: ada relasi dari database lain.'; END IF;
 DROP TEMPORARY TABLE IF EXISTS _sr_names;
 CREATE TEMPORARY TABLE _sr_names AS SELECT table_name FROM _sr_plan;
 SELECT COUNT(*) INTO v_bad FROM information_schema.KEY_COLUMN_USAGE k
   JOIN _sr_plan p ON p.table_name=k.REFERENCED_TABLE_NAME
   LEFT JOIN _sr_names c ON c.table_name=k.TABLE_NAME
   WHERE k.TABLE_SCHEMA=DATABASE() AND k.REFERENCED_TABLE_SCHEMA=DATABASE()
     AND (c.table_name IS NULL OR (k.REFERENCED_COLUMN_NAME<>'id' AND NOT EXISTS(
       SELECT 1 FROM information_schema.KEY_COLUMN_USAGE other_key
       WHERE other_key.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND other_key.TABLE_NAME=k.TABLE_NAME
         AND other_key.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND other_key.REFERENCED_COLUMN_NAME='id')));
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: dependency baru di luar inventory; review schema.'; END IF;
 INSERT INTO _sr_fk(child_table,child_column,parent_table)
   SELECT DISTINCT k.TABLE_NAME,k.COLUMN_NAME,k.REFERENCED_TABLE_NAME
   FROM information_schema.KEY_COLUMN_USAGE k JOIN _sr_plan p ON p.table_name=k.REFERENCED_TABLE_NAME
   WHERE k.TABLE_SCHEMA=DATABASE() AND k.REFERENCED_TABLE_SCHEMA=DATABASE() AND k.REFERENCED_COLUMN_NAME='id';
 -- Detect unreviewed logical references without a foreign key. Registry is handled separately.
 SELECT COUNT(*) INTO v_bad FROM information_schema.COLUMNS c JOIN information_schema.TABLES t
   ON t.TABLE_SCHEMA=c.TABLE_SCHEMA AND t.TABLE_NAME=c.TABLE_NAME AND t.TABLE_TYPE='BASE TABLE'
   LEFT JOIN _sr_plan p ON p.table_name=c.TABLE_NAME
   WHERE c.TABLE_SCHEMA=DATABASE() AND p.table_name IS NULL AND c.TABLE_NAME NOT IN ('employee_identity_keys','audit_logs')
     AND c.COLUMN_NAME IN ('employee_id','candidate_id','attendance_record_id','contract_id','production_transaction_id','payroll_run_id','payroll_period_id','previous_employee_id');
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: referensi logis baru di luar inventory.'; END IF;

 DROP TEMPORARY TABLE IF EXISTS _sr_rows;
 DROP TEMPORARY TABLE IF EXISTS _sr_parent;
 DROP TEMPORARY TABLE IF EXISTS _sr_child;
 DROP TEMPORARY TABLE IF EXISTS _sr_employees;
 DROP TEMPORARY TABLE IF EXISTS _sr_identities;
 DROP TEMPORARY TABLE IF EXISTS _sr_tables;
 CREATE TEMPORARY TABLE _sr_rows(table_name VARCHAR(64),row_id BIGINT UNSIGNED,PRIMARY KEY(table_name,row_id)) ENGINE=InnoDB;
 CREATE TEMPORARY TABLE _sr_parent(row_id BIGINT UNSIGNED PRIMARY KEY) ENGINE=InnoDB;
 CREATE TEMPORARY TABLE _sr_child(row_id BIGINT UNSIGNED PRIMARY KEY) ENGINE=InnoDB;
 CREATE TEMPORARY TABLE _sr_employees(id BIGINT UNSIGNED PRIMARY KEY) ENGINE=InnoDB;
 CREATE TEMPORARY TABLE _sr_identities(identity_uid CHAR(36) PRIMARY KEY) ENGINE=InnoDB;
 CREATE TEMPORARY TABLE _sr_tables(seq INT AUTO_INCREMENT PRIMARY KEY,table_name VARCHAR(64),before_count BIGINT,after_count BIGINT) ENGINE=InnoDB;
 INSERT INTO _sr_tables(table_name)
   SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' AND TABLE_NAME<>'audit_logs' ORDER BY TABLE_NAME;

 START TRANSACTION;
 SET v_tx=1;
 INSERT INTO _sr_employees SELECT id FROM employees WHERE current_site_id=v_site;
 INSERT INTO _sr_rows SELECT 'employees',id FROM _sr_employees;
 INSERT INTO _sr_rows SELECT 'recruitment_candidates',id FROM recruitment_candidates WHERE site_id=v_site;
 -- Root selection: explicit inventory only, employee ownership OR selected operational site.
 SELECT MAX(seq) INTO v_max FROM _sr_tables;
 SET v_i=1;
 WHILE v_i<=v_max DO
   SELECT table_name INTO v_table FROM _sr_tables WHERE seq=v_i;
   SET @sr_sql=CONCAT('SELECT COUNT(*) INTO @sr_count FROM `',REPLACE(v_table,'`','``'),'`');
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
   UPDATE _sr_tables SET before_count=@sr_count WHERE seq=v_i;
   IF EXISTS(SELECT 1 FROM _sr_plan WHERE table_name=v_table) AND v_table<>'employees' THEN
     IF EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=v_table AND COLUMN_NAME='employee_id') THEN
       SET @sr_sql=CONCAT('INSERT IGNORE INTO _sr_rows SELECT ',QUOTE(v_table),',r.id FROM `',v_table,'` r JOIN _sr_employees e ON e.id=r.employee_id');
       PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
     END IF;
     IF EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=v_table AND COLUMN_NAME='site_id') THEN
       SET @sr_sql=CONCAT('INSERT IGNORE INTO _sr_rows SELECT ',QUOTE(v_table),',id FROM `',v_table,'` WHERE site_id=',v_site);
       PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
     END IF;
     IF v_table IN ('employee_site_assistances','payroll_bpjs_transfer_authorizations') THEN
       SET @sr_sql=CONCAT('INSERT IGNORE INTO _sr_rows SELECT ',QUOTE(v_table),',id FROM `',v_table,'` WHERE home_site_id=',v_site,' OR ',IF(v_table='employee_site_assistances','host_site_id','target_site_id'),'=',v_site);
       PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
     END IF;
   END IF;
   SET v_i=v_i+1;
 END WHILE;
 -- Follow reviewed FKs childwards until stable. No employee from another site is added.
 SET v_changed=1;
 WHILE v_changed>0 DO
   SET v_changed=0; SET v_round=v_round+1;
   IF v_round>100 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: dependency closure tidak stabil.'; END IF;
   SELECT COALESCE(MAX(id),0) INTO v_max FROM _sr_fk;
   SET v_i=1;
   WHILE v_i<=v_max DO
     SELECT child_table,child_column,parent_table INTO v_child,v_column,v_parent FROM _sr_fk WHERE id=v_i;
     IF v_child<>'employees' THEN
       DELETE FROM _sr_parent;
       INSERT INTO _sr_parent SELECT row_id FROM _sr_rows WHERE table_name=v_parent;
       SET @sr_sql=CONCAT('INSERT IGNORE INTO _sr_rows SELECT ',QUOTE(v_child),',r.id FROM `',v_child,'` r JOIN _sr_parent p ON p.row_id=r.`',v_column,'`');
       PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; SET v_changed=v_changed+ROW_COUNT(); DEALLOCATE PREPARE sr_stmt;
     END IF;
     SET v_i=v_i+1;
   END WHILE;
 END WHILE;

 -- Every selected operational row must belong exclusively to the chosen site/employee set.
 SET v_i=1;
 SELECT MAX(seq) INTO v_max FROM _sr_tables;
 WHILE v_i<=v_max DO
   SELECT table_name INTO v_table FROM _sr_tables WHERE seq=v_i;
   DELETE FROM _sr_child;
   INSERT INTO _sr_child SELECT row_id FROM _sr_rows WHERE table_name=v_table;
   IF EXISTS(SELECT 1 FROM _sr_plan WHERE table_name=v_table) THEN
     IF EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=v_table AND COLUMN_NAME='employee_id') THEN
       SET @sr_sql=CONCAT('SELECT COUNT(*) INTO @sr_bad FROM `',v_table,'` r JOIN _sr_child c ON c.row_id=r.id LEFT JOIN _sr_employees e ON e.id=r.employee_id WHERE r.employee_id IS NOT NULL AND e.id IS NULL');
       PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
       IF @sr_bad<>0 THEN
         SET v_message=CONCAT('STOP: ',v_table,': ',@sr_bad,' baris terkait karyawan site lain.');
         SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT=v_message;
       END IF;
     END IF;
     IF EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=v_table AND COLUMN_NAME='site_id') THEN
       SET @sr_sql=CONCAT('SELECT COUNT(*) INTO @sr_bad FROM `',v_table,'` r JOIN _sr_child c ON c.row_id=r.id WHERE r.site_id<>',v_site);
       PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
       IF @sr_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: histori/transaksi karyawan mencakup site lain.'; END IF;
     END IF;
     SET @sr_sql=CONCAT('SELECT COUNT(*) INTO @sr_count FROM `',v_table,'` r JOIN _sr_child c ON c.row_id=r.id');
     PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
     UPDATE _sr_plan SET delete_count=@sr_count WHERE table_name=v_table;
   END IF;
   SET v_i=v_i+1;
 END WHILE;
 SELECT COUNT(*) INTO v_bad FROM employee_shift_assignments a
   JOIN _sr_rows t ON t.table_name='employee_shift_assignments' AND t.row_id=a.id
   JOIN shifts s ON s.id=a.shift_id WHERE s.site_id<>v_site;
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: ada penugasan shift karyawan pada site lain.'; END IF;
 SELECT COUNT(*) INTO v_bad FROM scheduled_employee_mutations m
   JOIN _sr_rows t ON t.table_name='scheduled_employee_mutations' AND t.row_id=m.id WHERE m.target_site_id<>v_site;
 IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jadwal mutasi menuju site lain; review manual.'; END IF;
 -- Rehire chains must never retain a dangling previous_employee_id, even without FK.
 IF EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND COLUMN_NAME='previous_employee_id') THEN
   SET @sr_sql='SELECT COUNT(*) INTO @sr_bad FROM employees e JOIN _sr_employees p ON p.id=e.previous_employee_id LEFT JOIN _sr_rows chosen ON chosen.table_name=''employees'' AND chosen.row_id=e.id WHERE chosen.row_id IS NULL';
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
   IF @sr_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: riwayat masuk kembali terhubung karyawan site lain.'; END IF;
 END IF;
 -- Any reviewed operational FK leading OUT of the selected set is a cross-site dependency.
 SELECT COALESCE(MAX(id),0) INTO v_max FROM _sr_fk; SET v_i=1;
 WHILE v_i<=v_max DO
   SELECT child_table,child_column,parent_table INTO v_child,v_column,v_parent FROM _sr_fk WHERE id=v_i;
   DELETE FROM _sr_child; INSERT INTO _sr_child SELECT row_id FROM _sr_rows WHERE table_name=v_child;
   DELETE FROM _sr_parent; INSERT INTO _sr_parent SELECT row_id FROM _sr_rows WHERE table_name=v_parent;
   SET @sr_sql=CONCAT('SELECT COUNT(*) INTO @sr_bad FROM `',v_child,'` c JOIN _sr_child t ON t.row_id=c.id LEFT JOIN _sr_parent p ON p.row_id=c.`',v_column,'` WHERE c.`',v_column,'` IS NOT NULL AND p.row_id IS NULL');
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
   IF @sr_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: dependency operasional melintasi batas site.'; END IF;
   SET v_i=v_i+1;
 END WHILE;
 -- Assistance/transfer history is inherently cross-site: do not silently erase the other side.
 IF EXISTS(SELECT 1 FROM _sr_rows WHERE table_name IN ('employee_site_assistances','payroll_bpjs_transfer_authorizations')) THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: ada histori perbantuan/pengalihan BPJS lintas site. Review manual.';
 END IF;
 -- Registry keys can be released only if no employee outside this site shares the identity.
 IF EXISTS(SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employee_identity_keys' AND TABLE_TYPE='BASE TABLE') THEN
   IF EXISTS(SELECT 1 FROM information_schema.KEY_COLUMN_USAGE WHERE REFERENCED_TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME='employee_identity_keys') THEN
     SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: ada dependency baru pada registry identitas.';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employee_identity_keys' AND ENGINE='InnoDB') THEN
     SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: registry identitas harus InnoDB.';
   END IF;
   SET @sr_sql='INSERT IGNORE INTO _sr_identities SELECT COALESCE(e.identity_uid,e.uid) FROM employees e JOIN _sr_employees t ON t.id=e.id';
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
   SET @sr_sql='SELECT COUNT(*) INTO @sr_bad FROM employees e JOIN _sr_identities i ON i.identity_uid=COALESCE(e.identity_uid,e.uid) LEFT JOIN _sr_employees t ON t.id=e.id WHERE t.id IS NULL';
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
   IF @sr_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: identitas karyawan juga digunakan site lain.'; END IF;
   SELECT COUNT(*) INTO v_registry FROM employee_identity_keys k JOIN _sr_identities i ON i.identity_uid=k.identity_uid;
 END IF;
 SELECT COALESCE(SUM(delete_count),0)+v_registry INTO v_total FROM _sr_plan;
 IF p_mode='EXECUTE' AND (p_expected<>v_total OR v_total=0) THEN
   SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jumlah target berubah/kosong. Jalankan PREVIEW ulang.';
 END IF;
 SELECT (SELECT COUNT(*) FROM payroll_runs WHERE status='PROCESSING')
   +(SELECT COUNT(*) FROM attendance_daily_finalization_runs WHERE status='RUNNING')
   +(SELECT COUNT(*) FROM cron_runs WHERE status='RUNNING') INTO v_bad;
 IF p_mode='EXECUTE' AND v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: masih ada proses RUNNING/PROCESSING.'; END IF;
 SELECT DATABASE() target_database,p_site site,p_mode mode,v_total planned_delete_rows,v_registry identity_keys_to_release,v_bad active_processes;
 SELECT p.table_name,t.before_count,p.delete_count planned_delete_count,t.before_count-p.delete_count preserved_count
   FROM _sr_plan p JOIN _sr_tables t ON t.table_name=p.table_name ORDER BY p.table_name;
 IF p_mode='PREVIEW' THEN
   ROLLBACK; SET v_tx=0;
   SET SESSION SQL_SAFE_UPDATES=v_safe; SET SESSION time_zone=v_timezone;
   DO RELEASE_LOCK(v_lock_name); SET v_lock=0;
   SELECT 'PREVIEW_ONLY_NO_APPLICATION_DATA_CHANGED' result;
   LEAVE main;
 END IF;

 UPDATE payroll_periods p JOIN _sr_rows t ON t.table_name='payroll_periods' AND t.row_id=p.id SET p.current_run_id=NULL;
 IF EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND COLUMN_NAME='previous_employee_id') THEN
   SET @sr_sql='UPDATE employees e JOIN _sr_employees t ON t.id=e.id SET e.previous_employee_id=NULL';
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
 END IF;
 IF v_registry>0 THEN
   DELETE k FROM employee_identity_keys k JOIN _sr_identities i ON i.identity_uid=k.identity_uid;
 END IF;
 -- Topological deletion: child tables first; self rehire link was explicitly cleared above.
 WHILE EXISTS(SELECT 1 FROM _sr_plan WHERE done=0) DO
   DELETE FROM _sr_names; INSERT INTO _sr_names SELECT table_name FROM _sr_plan WHERE done=0;
   SET v_table=NULL;
   SELECT MIN(p.table_name) INTO v_table FROM _sr_plan p WHERE p.done=0 AND NOT EXISTS(
     SELECT 1 FROM _sr_fk f JOIN _sr_names child ON child.table_name=f.child_table
       WHERE f.parent_table=p.table_name AND f.child_table<>f.parent_table
         AND NOT (f.child_table='payroll_periods' AND f.child_column='current_run_id' AND f.parent_table='payroll_runs'));
   IF v_table IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: dependency cycle baru; seluruh perubahan rollback.'; END IF;
   DELETE FROM _sr_child; INSERT INTO _sr_child SELECT row_id FROM _sr_rows WHERE table_name=v_table;
   SET @sr_sql=CONCAT('DELETE r FROM `',v_table,'` r JOIN _sr_child t ON t.row_id=r.id');
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; SET @sr_deleted=ROW_COUNT(); DEALLOCATE PREPARE sr_stmt;
   IF @sr_deleted<>(SELECT delete_count FROM _sr_plan WHERE table_name=v_table) THEN
     SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jumlah DELETE tidak sesuai rencana; rollback.';
   END IF;
   UPDATE _sr_plan SET done=1 WHERE table_name=v_table;
 END WHILE;
 -- Every table must retain exactly its unselected rows; files/config/other-site counts stay intact.
 SELECT MAX(seq) INTO v_max FROM _sr_tables; SET v_i=1;
 WHILE v_i<=v_max DO
   SELECT table_name INTO v_table FROM _sr_tables WHERE seq=v_i;
   SET @sr_sql=CONCAT('SELECT COUNT(*) INTO @sr_count FROM `',REPLACE(v_table,'`','``'),'`');
   PREPARE sr_stmt FROM @sr_sql; EXECUTE sr_stmt; DEALLOCATE PREPARE sr_stmt;
   UPDATE _sr_tables SET after_count=@sr_count WHERE seq=v_i;
   IF @sr_count<>(SELECT before_count FROM _sr_tables WHERE seq=v_i)-
      COALESCE((SELECT delete_count FROM _sr_plan WHERE table_name=v_table),IF(v_table='employee_identity_keys',v_registry,0)) THEN
     SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jumlah baris terpelihara berubah; rollback.';
   END IF;
   SET v_i=v_i+1;
 END WHILE;
 INSERT INTO audit_logs(uid,record_uid,module,action,table_name,site_id,description,reason,after_data)
   VALUES(UUID(),v_marker,'SYSTEM','OTHER','employees',v_site,
     CONCAT('Owner-run cleansing sebelum import ulang site ',p_site,'.'),
     'Refresh satu site; site lain, master, files/R2, sequence dan audit dipertahankan.',
     JSON_OBJECT('refreshVersion','20261207','site',p_site,'deletedRows',v_total,'identityKeysReleased',v_registry,'r2ObjectsDeleted',0));
 COMMIT; SET v_tx=0;
 SET SESSION SQL_SAFE_UPDATES=v_safe; SET SESSION time_zone=v_timezone;
 DO RELEASE_LOCK(v_lock_name); SET v_lock=0;
 SELECT 'SITE_REFRESH_COMMITTED' result,p_site site,v_total deleted_rows,'FILES_R2_UNCHANGED' storage_status;
END$$
DELIMITER ;
CALL owner_site_refresh_20261207(@site_refresh_database,@site_refresh_site,@site_refresh_mode,
 @site_refresh_expected_delete_rows,@site_refresh_backup_confirmed,@site_refresh_writers_stopped);
DROP PROCEDURE IF EXISTS owner_site_refresh_20261207;
