-- Generated OWNER-RUN import. Contains personal data; keep outside version control.
-- DRAFT: cross-site ID/NIK collisions were found in read-only preflight.
-- Resolve cross-site-conflicts.csv before EXECUTE. Do not bypass collision guards.
-- Target: MariaDB 10.4+ existing HRIS schema. SQL client must support DELIMITER.
-- Source SHA256: __SOURCE_HASH__
-- Baseline: 2026-12-07. __EMPLOYEE_COUNT__ employees; __ACTIVE_COUNT__ ACTIVE shifts; __JOB_COUNT__ production primary jobs. Contracts as of baseline 7 Desember.
-- 1) Backup; deploy accompanying date/number fixes; verify prerequisites already installed. No schema changes in this file; requires current identity/rehire schema.
-- 2) Fill exact DB name below. Run entire file as SCRIPT in PREVIEW mode first.
-- 3) Stop app writers/public recruitment/workers/cron, set both confirmations=1,
--    mode EXECUTE, then run entire file. Success COMMITs; error rolls back.
-- No R2 downloads/uploads/deletes. No Attendance, Production or Payroll facts.
-- Replay of the SAME file returns ALREADY_IMPORTED; never overwrites employees.
-- Reconstructed contracts are metadata, not signed documents. See runbook.
-- Deploy API support for the approved Semarang source before EXECUTE.
SET NAMES utf8mb4;
SET time_zone='+00:00';
SET @smg_expected_database='ISI_NAMA_DATABASE_TARGET';
SET @smg_mode='PREVIEW';
SET @smg_backup_confirmed=0;
SET @smg_writers_stopped=0;

DROP TEMPORARY TABLE IF EXISTS _smg_source;
DROP TEMPORARY TABLE IF EXISTS _smg_contract_source;
DROP TEMPORARY TABLE IF EXISTS _smg_number_source;
CREATE TEMPORARY TABLE _smg_source (
  source_row INT PRIMARY KEY,uid CHAR(36) NOT NULL UNIQUE,
  employee_number VARCHAR(50) NOT NULL UNIQUE,type_code VARCHAR(30) NOT NULL,
  status_code VARCHAR(20) NOT NULL,is_pocokan TINYINT NOT NULL,origin_factory VARCHAR(150),module_code VARCHAR(30),section_code VARCHAR(30),
  full_name VARCHAR(150) NOT NULL,nickname VARCHAR(100),national_id_number VARCHAR(30) UNIQUE,
  family_card_number VARCHAR(30),gender VARCHAR(10) NOT NULL,birth_place VARCHAR(100),birth_date DATE,
  address TEXT,rtrw VARCHAR(7),kelurahan VARCHAR(100),kecamatan VARCHAR(100),city VARCHAR(100),
  position_code VARCHAR(30),department_code VARCHAR(30),
  education_level VARCHAR(30),religion VARCHAR(30),marital_status VARCHAR(20),phone VARCHAR(30),email VARCHAR(191) UNIQUE,
  bpjs_health_number VARCHAR(30),bpjs_employment_number VARCHAR(30),
  join_date DATE,join_date_training DATE,join_date_borong DATE,resign_date DATE,resign_reason VARCHAR(255),notes TEXT NOT NULL
) ENGINE=InnoDB;
CREATE TEMPORARY TABLE _smg_contract_source (
  uid CHAR(36) PRIMARY KEY,employee_uid CHAR(36) NOT NULL,contract_number VARCHAR(100) NOT NULL UNIQUE,
  type_code VARCHAR(30) NOT NULL,sequence_number INT NOT NULL,start_date DATE NOT NULL,end_date DATE NULL,
  status VARCHAR(20) NOT NULL
) ENGINE=InnoDB;
CREATE TEMPORARY TABLE _smg_number_source (
  prefix CHAR(3) NOT NULL,join_date DATE NOT NULL,last_sequence INT NOT NULL,PRIMARY KEY(prefix,join_date)
) ENGINE=InnoDB;
DROP TEMPORARY TABLE IF EXISTS _smg_position_source;
CREATE TEMPORARY TABLE _smg_position_source(code VARCHAR(30) PRIMARY KEY,name VARCHAR(100) NOT NULL,category VARCHAR(20) NOT NULL) ENGINE=InnoDB;
DROP TEMPORARY TABLE IF EXISTS _smg_doc_source;
CREATE TEMPORARY TABLE _smg_doc_source(uid CHAR(36) PRIMARY KEY,employee_uid CHAR(36) NOT NULL,document_type VARCHAR(20) NOT NULL,external_url VARCHAR(1000) NOT NULL,UNIQUE(employee_uid,document_type)) ENGINE=InnoDB;
DROP TEMPORARY TABLE IF EXISTS _smg_archive_modules;
DROP TEMPORARY TABLE IF EXISTS _smg_archive_mappings;
CREATE TEMPORARY TABLE _smg_archive_modules(code VARCHAR(30) PRIMARY KEY,name VARCHAR(100) NOT NULL) ENGINE=InnoDB;
CREATE TEMPORARY TABLE _smg_archive_mappings(module_code VARCHAR(30),section_code VARCHAR(30),PRIMARY KEY(module_code,section_code)) ENGINE=InnoDB;
-- __PAYLOAD__

DELIMITER $$
DROP PROCEDURE IF EXISTS owner_semarang_refresh_import_20261207$$
CREATE PROCEDURE owner_semarang_refresh_import_20261207(IN p_database VARCHAR(64),IN p_mode VARCHAR(10),IN p_backup INT,IN p_stopped INT)
SQL SECURITY INVOKER
main: BEGIN
  DECLARE v_bad BIGINT DEFAULT 0;
  DECLARE v_site BIGINT UNSIGNED;
  DECLARE v_shift BIGINT UNSIGNED;
  DECLARE v_safe INT DEFAULT 0;
  DECLARE v_tx INT DEFAULT 0;
  DECLARE v_lock INT DEFAULT 0;
  DECLARE v_contract_lock INT DEFAULT 0;
  DECLARE v_lock_name VARCHAR(64);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    IF v_tx=1 THEN ROLLBACK; END IF;
    SET SESSION SQL_SAFE_UPDATES=v_safe;
    IF v_contract_lock=1 THEN DO RELEASE_LOCK('hris:employee-contract-number'); END IF;
    IF v_lock=1 THEN DO RELEASE_LOCK(v_lock_name); END IF;
    RESIGNAL;
  END;
  SET v_safe=@@SESSION.SQL_SAFE_UPDATES;
  IF p_database IS NULL OR DATABASE() IS NULL OR BINARY p_database<>BINARY DATABASE()
    OR p_database='ISI_NAMA_DATABASE_TARGET' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: nama database target belum diisi/tidak cocok.';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('PREVIEW','EXECUTE') OR @@FOREIGN_KEY_CHECKS<>1 OR @@AUTOCOMMIT<>1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: mode PREVIEW/EXECUTE, FK aktif, koneksi baru autocommit=1 wajib.';
  END IF;
  IF p_mode='EXECUTE' AND (COALESCE(p_backup,0)<>1 OR COALESCE(p_stopped,0)<>1) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: backup dan penghentian writer/cron wajib dikonfirmasi.';
  END IF;
  SET v_lock_name=CONCAT('smg-import:',LEFT(SHA2(DATABASE(),256),40));
  SELECT GET_LOCK(v_lock_name,0) INTO v_lock;
  IF COALESCE(v_lock,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: import lain sedang berjalan.'; END IF;
  SELECT GET_LOCK('hris:employee-contract-number',0) INTO v_contract_lock;
  IF COALESCE(v_contract_lock,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: generator nomor kontrak sedang dipakai.'; END IF;
  SET SESSION SQL_SAFE_UPDATES=0;
  SELECT COUNT(*) INTO v_bad FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND COLUMN_NAME='join_date' AND IS_NULLABLE='YES';
  IF v_bad<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jalankan migration nullable join_date dahulu.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM information_schema.CHECK_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='employees' AND
      (CONSTRAINT_NAME='chk_employees_join_phase_order'
       OR (CONSTRAINT_NAME='chk_employees_training_join_date' AND LOCATE('join_date_borong',CHECK_CLAUSE)>0));
  IF v_bad<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jalankan migration prasyarat fase join dan master legacy.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND ENGINE='InnoDB'
    AND TABLE_NAME IN ('employees','employee_identity_keys','production_modules','production_module_sections','employee_types','employee_employment_histories','employee_contracts',
      'employee_contract_lifecycle_events','employee_shift_assignments','employee_job_assignments','employee_number_sequences','audit_logs','employee_documents','positions','departments');
  IF v_bad<>15 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: semua tabel import harus tersedia dan InnoDB.'; END IF;
  IF (SELECT COUNT(*) FROM _smg_source)<>__EMPLOYEE_COUNT__
    OR (SELECT COUNT(*) FROM _smg_source WHERE status_code='ACTIVE')<>__ACTIVE_COUNT__
    OR (SELECT COUNT(*) FROM _smg_contract_source)<>__CONTRACT_COUNT__ OR (SELECT COUNT(*) FROM _smg_doc_source)<>__DOCUMENT_COUNT__ THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: staging tidak lengkap. Jalankan SELURUH file SQL.';
  END IF;
  SELECT COUNT(*) INTO v_bad FROM employee_types WHERE code='LEGACY_UNKNOWN' AND name='-' AND is_active=0;
  IF v_bad<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: master LEGACY_UNKNOWN harus label - dan nonaktif.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM sites WHERE code='SEMARANG' AND employee_number_prefix='SMG' AND is_active=1;
  IF v_bad<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: site Semarang/prefix SMG tidak sesuai.'; END IF;
  SELECT id INTO v_site FROM sites WHERE code='SEMARANG';
  SELECT COUNT(*) INTO v_bad FROM shifts WHERE site_id=v_site AND code='BORONGAN_DEFAULT' AND is_active=1
    AND start_time='06:00:00' AND end_time='15:00:00' AND crosses_midnight=0;
  IF v_bad<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: Shift Borongan Semarang 06:00-15:00 tidak tersedia/sesuai.'; END IF;
  SELECT id INTO v_shift FROM shifts WHERE site_id=v_site AND code='BORONGAN_DEFAULT';

  START TRANSACTION;
  SET v_tx=1;
  -- Audit marker is source-specific. A replay never updates imported data.
  SELECT COUNT(*) INTO v_bad FROM audit_logs WHERE record_uid='__IMPORT_UID__' AND action='OTHER' AND module='EMPLOYEES';
  IF v_bad>0 THEN
    IF (SELECT COUNT(*) FROM employees e JOIN _smg_source x ON x.uid=e.uid)<>__EMPLOYEE_COUNT__
      OR (SELECT COUNT(*) FROM employee_contracts c JOIN _smg_contract_source x ON x.uid=c.uid)<>__CONTRACT_COUNT__
      OR (SELECT COUNT(*) FROM employee_documents d JOIN _smg_doc_source x ON x.uid=d.uid)<>__DOCUMENT_COUNT__ THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: marker import ada tetapi data tidak lengkap. Jangan auto-repair/overwrite.';
    END IF;
    SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN employees e ON e.uid=x.uid
      WHERE x.status_code='ACTIVE' AND (
        NOT EXISTS(SELECT 1 FROM employee_shift_assignments a WHERE a.employee_id=e.id AND a.effective_from='2026-12-07')
        OR (x.type_code IN ('BORONGAN','TRAINING') AND NOT EXISTS(SELECT 1 FROM employee_job_assignments a WHERE a.employee_id=e.id AND a.effective_from='2026-12-07'))
        OR NOT EXISTS(SELECT 1 FROM employee_employment_histories h WHERE h.employee_id=e.id AND h.effective_from='2026-12-07')
      );
    IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: assignment baseline import sudah berubah/hilang. Review manual, tanpa overwrite.'; END IF;
    SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN employees e ON e.uid=x.uid
      WHERE NOT(e.identity_uid<=>x.uid)
        OR (x.national_id_number IS NOT NULL AND NOT EXISTS(SELECT 1 FROM employee_identity_keys k WHERE k.kind='NIK' AND k.value=x.national_id_number AND k.identity_uid=x.uid))
        OR (x.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM employee_identity_keys k WHERE k.kind='EMAIL' AND k.value=x.email AND k.identity_uid=x.uid));
    IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: registry identitas import berubah/hilang. Review manual.'; END IF;
    ROLLBACK; SET v_tx=0;
    SET SESSION SQL_SAFE_UPDATES=v_safe;
    DO RELEASE_LOCK('hris:employee-contract-number'); SET v_contract_lock=0;
    DO RELEASE_LOCK(v_lock_name); SET v_lock=0;
    SELECT 'ALREADY_IMPORTED_NO_CHANGES' result;
    LEAVE main;
  END IF;
  IF (SELECT COUNT(*) FROM employees WHERE current_site_id=v_site)<>0
    OR (SELECT COUNT(*) FROM attendance_records WHERE site_id=v_site)<>0
    OR (SELECT COUNT(*) FROM recruitment_candidates WHERE site_id=v_site)<>0
    OR (SELECT COUNT(*) FROM production_transactions WHERE site_id=v_site)<>0
    OR (SELECT COUNT(*) FROM payroll_periods WHERE site_id=v_site)<>0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: site Semarang belum kosong. Import ini bukan merge/overwrite.';
  END IF;
  IF p_mode='EXECUTE' AND (
    (SELECT COUNT(*) FROM cron_runs WHERE status='RUNNING')>0 OR
    (SELECT COUNT(*) FROM attendance_daily_finalization_runs WHERE status='RUNNING')>0 OR
    (SELECT COUNT(*) FROM payroll_runs WHERE status='PROCESSING')>0) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: proses background masih berjalan/tersangkut.';
  END IF;

  -- No merge across sites, including historical identity claims.
  SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN employees e
    ON e.uid=x.uid OR e.employee_number=x.employee_number
      OR (x.national_id_number IS NOT NULL AND e.national_id_number=x.national_id_number)
      OR (x.email IS NOT NULL AND e.email=x.email);
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: ID/NIK/email sudah dipakai karyawan existing; review lintas site.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN employee_identity_keys k
    ON (k.kind='NIK' AND k.value=x.national_id_number) OR (k.kind='EMAIL' AND k.value=x.email);
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: registry identitas sudah mengklaim NIK/email sumber.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM _smg_contract_source x JOIN employee_contracts c ON c.uid=x.uid OR c.contract_number=x.contract_number;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: nomor/UID kontrak import bertabrakan.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM information_schema.TRIGGERS t WHERE t.TRIGGER_SCHEMA=DATABASE() AND (
    (t.EVENT_MANIPULATION='INSERT' AND t.EVENT_OBJECT_TABLE IN ('employees','employee_identity_keys','positions','departments','production_modules','production_module_sections','employee_contracts','employee_contract_lifecycle_events','employee_employment_histories','employee_shift_assignments','employee_job_assignments','employee_documents','employee_number_sequences','audit_logs'))
    OR (t.EVENT_MANIPULATION='UPDATE' AND t.EVENT_OBJECT_TABLE='employee_number_sequences'))
    AND NOT (t.EVENT_OBJECT_TABLE='employees' AND t.EVENT_MANIPULATION='INSERT' AND t.ACTION_TIMING='BEFORE'
      AND BINARY t.TRIGGER_NAME=BINARY 'trg_employees_barcode_bi'
      AND BINARY LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(TRIM(TRAILING ';' FROM TRIM(t.ACTION_STATEMENT)),'`',''),' ',''),CHAR(9),''),CHAR(10),''),CHAR(13),''))=BINARY 'setnew.barcode=new.employee_number');
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: trigger import belum direview.'; END IF;

  -- Owner approved source job titles and a separate office department. Preview rolls back these inserts.
  SELECT COUNT(*) INTO v_bad FROM _smg_position_source x JOIN positions p ON p.code=x.code
    WHERE BINARY p.name<>BINARY x.name OR p.category<>x.category OR p.is_active<>1;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: master jabatan bertabrakan; review mapping.'; END IF;
  INSERT INTO positions(uid,code,name,category)
    SELECT UUID(),x.code,x.name,x.category FROM _smg_position_source x
    WHERE NOT EXISTS(SELECT 1 FROM positions p WHERE p.code=x.code);
  SELECT COUNT(*) INTO v_bad FROM departments WHERE site_id=v_site AND code='SMG_OFFICE'
    AND (name<>'Kantor & Umum' OR is_active<>1);
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: master departemen kantor bertabrakan.'; END IF;
  INSERT INTO departments(uid,site_id,code,name)
    SELECT UUID(),v_site,'SMG_OFFICE','Kantor & Umum'
    WHERE EXISTS(SELECT 1 FROM _smg_source WHERE department_code='SMG_OFFICE')
      AND NOT EXISTS(SELECT 1 FROM departments WHERE site_id=v_site AND code='SMG_OFFICE');
  SELECT COUNT(*) INTO v_bad FROM _smg_archive_modules x JOIN production_modules m ON m.site_id=v_site AND m.code=x.code
    WHERE BINARY m.name<>BINARY x.name OR m.is_active<>0;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: master modul arsip bertabrakan.'; END IF;
  INSERT INTO production_modules(uid,site_id,code,name,description,is_active)
    SELECT UUID(),v_site,x.code,x.name,'Arsip karyawan resign sumber Semarang 5 Desember 2026.',0 FROM _smg_archive_modules x
    WHERE NOT EXISTS(SELECT 1 FROM production_modules m WHERE m.site_id=v_site AND m.code=x.code);
  SELECT COUNT(*) INTO v_bad FROM _smg_archive_mappings x LEFT JOIN production_sections s ON s.code=x.section_code AND s.is_active=1 WHERE s.id IS NULL;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: master bagian arsip tidak tersedia.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM _smg_archive_mappings x JOIN production_modules m ON m.site_id=v_site AND m.code=x.module_code
    JOIN production_sections s ON s.code=x.section_code JOIN production_module_sections p ON p.production_module_id=m.id AND p.production_section_id=s.id
    WHERE p.is_active<>0;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: pasangan modul arsip existing masih aktif.'; END IF;
  INSERT INTO production_module_sections(uid,production_module_id,production_section_id,is_active)
    SELECT UUID(),m.id,s.id,0 FROM _smg_archive_mappings x JOIN production_modules m ON m.site_id=v_site AND m.code=x.module_code
    JOIN production_sections s ON s.code=x.section_code
    WHERE NOT EXISTS(SELECT 1 FROM production_module_sections p WHERE p.production_module_id=m.id AND p.production_section_id=s.id);
  DROP TEMPORARY TABLE IF EXISTS _smg_resolved;
  CREATE TEMPORARY TABLE _smg_resolved ENGINE=InnoDB AS
    SELECT x.source_row,x.uid,et.id type_id,et.is_active type_active,es.id status_id,
      es.allows_attendance,es.allows_production,pms.id mapping_id,
      pj.id job_id,pos.id position_id,dep.id department_id
    FROM _smg_source x
    LEFT JOIN employee_types et ON et.code=x.type_code
    LEFT JOIN employee_statuses es ON es.code=x.status_code
    LEFT JOIN production_modules pm ON pm.site_id=v_site AND pm.code=x.module_code AND (pm.is_active=1 OR x.status_code<>'ACTIVE')
    LEFT JOIN production_sections ps ON ps.code=x.section_code AND ps.is_active=1
    LEFT JOIN production_module_sections pms ON pms.production_module_id=pm.id AND pms.production_section_id=ps.id AND (pms.is_active=1 OR x.status_code<>'ACTIVE')
    LEFT JOIN production_jobs pj ON pj.code=CONCAT('BORONGAN-',x.section_code) AND pj.is_active=1
    LEFT JOIN positions pos ON pos.code=x.position_code AND pos.is_active=1
    LEFT JOIN departments dep ON dep.site_id=v_site AND dep.code=x.department_code AND dep.is_active=1;
  SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN _smg_resolved r ON r.uid=x.uid
    WHERE r.type_id IS NULL OR r.status_id IS NULL
      OR (x.status_code='ACTIVE' AND (r.position_id IS NULL OR r.department_id IS NULL OR x.join_date IS NULL OR (x.type_code IN ('BORONGAN','TRAINING') AND (r.mapping_id IS NULL OR r.job_id IS NULL))))
      OR (x.module_code IS NOT NULL AND r.mapping_id IS NULL)
      OR (x.status_code='ACTIVE' AND (r.type_active<>1 OR r.allows_attendance<>1 OR r.allows_production<>1))
      OR (x.status_code<>'ACTIVE' AND (r.allows_attendance<>0 OR r.allows_production<>0))
      OR (x.type_code='LEGACY_UNKNOWN' AND x.status_code='ACTIVE');
  IF v_bad<>0 OR (SELECT COUNT(*) FROM _smg_resolved)<>__EMPLOYEE_COUNT__ THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: mapping master tidak lengkap/ambigu.';
  END IF;
  SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN _smg_resolved r ON r.uid=x.uid
    WHERE x.status_code='ACTIVE' AND x.type_code IN ('BORONGAN','TRAINING') AND (
      (SELECT COUNT(*) FROM production_job_rates rate WHERE rate.site_id=v_site AND rate.production_job_id=r.job_id
        AND rate.status='ACTIVE' AND rate.effective_from<='2026-12-07'
        AND (rate.effective_to IS NULL OR rate.effective_to>='2026-12-07'))<>1
    );
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: tarif aktif tanggal pilot hilang atau overlap.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM _smg_contract_source x LEFT JOIN contract_types ct ON ct.code=x.type_code AND ct.is_active=1
    WHERE ct.id IS NULL;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: master jenis kontrak tidak tersedia.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM _smg_number_source n
    LEFT JOIN sites s ON s.employee_number_prefix=n.prefix WHERE s.id IS NULL;
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: prefix ID lama tidak dikenali master site.'; END IF;

  SELECT DATABASE() target_database,p_mode mode,'2026-12-07' baseline,
    __EMPLOYEE_COUNT__ employees,__ACTIVE_COUNT__ active_employees,__CONTRACT_COUNT__ contracts,
    __ACTIVE_COUNT__ shifts,__JOB_COUNT__ primary_jobs,__DOCUMENT_COUNT__ documents;
  SELECT type_code,status_code,COUNT(*) total FROM _smg_source GROUP BY type_code,status_code;
  SELECT module_code,section_code,COUNT(*) total FROM _smg_source WHERE status_code='ACTIVE' GROUP BY module_code,section_code;
  SELECT status,COUNT(*) total,MIN(start_date) earliest_start,MAX(end_date) latest_end
    FROM _smg_contract_source GROUP BY status;
  SELECT '__HELD_COUNT__' held_employee_rows;
  SELECT COUNT(*) unknown_join_dates FROM _smg_source WHERE join_date IS NULL;
  IF p_mode='PREVIEW' THEN
    ROLLBACK; SET v_tx=0;
    SET SESSION SQL_SAFE_UPDATES=v_safe;
    DO RELEASE_LOCK('hris:employee-contract-number'); SET v_contract_lock=0;
    DO RELEASE_LOCK(v_lock_name); SET v_lock=0;
    SELECT 'PREVIEW_ONLY_NO_APPLICATION_DATA_CHANGED' result;
    LEAVE main;
  END IF;

  INSERT INTO employees(uid,identity_uid,is_pocokan,origin_factory,employee_number,employee_type_id,employee_status_id,current_site_id,
    current_department_id,current_position_id,current_production_module_section_id,full_name,nickname,national_id_number,family_card_number,gender,
    birth_place,birth_date,address,rtrw,kelurahan,kecamatan,city,education_level,religion,marital_status,phone,email,
    bpjs_health_number,bpjs_employment_number,join_date,join_date_training,join_date_borong,resign_date,resign_reason,notes)
  SELECT x.uid,x.uid,x.is_pocokan,x.origin_factory,x.employee_number,r.type_id,r.status_id,v_site,r.department_id,r.position_id,r.mapping_id,x.full_name,x.nickname,
    x.national_id_number,x.family_card_number,x.gender,x.birth_place,x.birth_date,x.address,x.rtrw,x.kelurahan,
    x.kecamatan,x.city,x.education_level,x.religion,x.marital_status,x.phone,x.email,x.bpjs_health_number,
    x.bpjs_employment_number,x.join_date,x.join_date_training,x.join_date_borong,x.resign_date,x.resign_reason,x.notes
  FROM _smg_source x JOIN _smg_resolved r ON r.uid=x.uid ORDER BY x.source_row;

  INSERT INTO employee_identity_keys(kind,value,identity_uid)
    SELECT 'NIK',national_id_number,uid FROM _smg_source WHERE national_id_number IS NOT NULL
    UNION ALL SELECT 'EMAIL',email,uid FROM _smg_source WHERE email IS NOT NULL;
  SELECT COUNT(*) INTO v_bad FROM _smg_source x JOIN employees e ON e.uid=x.uid
    WHERE e.identity_uid<>e.uid OR e.previous_employee_id IS NOT NULL OR e.is_pocokan<>x.is_pocokan OR NOT(e.origin_factory<=>x.origin_factory)
      OR (x.national_id_number IS NOT NULL AND NOT EXISTS(SELECT 1 FROM employee_identity_keys k WHERE k.kind='NIK' AND k.value=x.national_id_number AND k.identity_uid=e.uid))
      OR (x.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM employee_identity_keys k WHERE k.kind='EMAIL' AND k.value=x.email AND k.identity_uid=e.uid));
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: registry identitas hasil import tidak sesuai.'; END IF;

  -- Current placement is known at pilot baseline only. Never invent earlier modules.
  INSERT INTO employee_employment_histories(uid,employee_id,site_id,department_id,position_id,production_module_section_id,
    employee_type_id,employee_status_id,effective_from,change_type,reason,notes)
  SELECT UUID(),e.id,v_site,r.department_id,r.position_id,r.mapping_id,r.type_id,r.status_id,'2026-12-07','INITIAL',
    'Penempatan awal berdasarkan data karyawan Semarang.',
    'Berlaku mulai 7 Desember 2026; berdasarkan data per 5 Desember 2026.'
  FROM _smg_source x JOIN employees e ON e.uid=x.uid JOIN _smg_resolved r ON r.uid=x.uid WHERE x.status_code='ACTIVE';

  INSERT INTO employee_contracts(uid,employee_id,contract_number,contract_type_id,sequence_number,
    start_date,end_date,status,position_name_snapshot,site_name_snapshot,terms_json,notes)
  SELECT x.uid,e.id,x.contract_number,ct.id,x.sequence_number,x.start_date,x.end_date,x.status,pos.name,s.name,
    JSON_OBJECT('legacyImport',JSON_OBJECT('sourceHash','__SOURCE_HASH__','reconstructed',true,'signedDocument',false)),
    CASE WHEN x.type_code='PKWTT' THEN 'Perjanjian kerja waktu tidak tertentu.' ELSE 'Masa kontrak 12 bulan, dengan perpanjangan mengikuti periode kontrak sebelumnya.' END
  FROM _smg_contract_source x JOIN employees e ON e.uid=x.employee_uid
    JOIN contract_types ct ON ct.code=x.type_code JOIN sites s ON s.id=v_site
    JOIN _smg_resolved r ON r.uid=e.uid JOIN positions pos ON pos.id=r.position_id;
  INSERT INTO employee_contract_lifecycle_events(uid,contract_id,from_status,to_status,effective_date,reason,source)
  SELECT UUID(),c.id,NULL,c.status,
    CASE WHEN c.status='EXPIRED' THEN DATE_ADD(c.end_date,INTERVAL 1 DAY) ELSE c.start_date END,
    'Pencatatan status kontrak berdasarkan migrasi data per 5 Desember 2026.','MANUAL'
  FROM employee_contracts c JOIN _smg_contract_source x ON x.uid=c.uid;

  INSERT INTO employee_shift_assignments(uid,employee_id,shift_id,effective_from,work_days_json)
  SELECT UUID(),e.id,v_shift,'2026-12-07',JSON_ARRAY(1,2,3,4,5)
    FROM employees e JOIN _smg_source x ON x.uid=e.uid WHERE x.status_code='ACTIVE';
  INSERT INTO employee_job_assignments(uid,employee_id,production_job_id,site_id,effective_from,is_primary,status)
  SELECT UUID(),e.id,r.job_id,v_site,'2026-12-07',1,'ACTIVE'
    FROM employees e JOIN _smg_source x ON x.uid=e.uid JOIN _smg_resolved r ON r.uid=x.uid WHERE x.status_code='ACTIVE' AND x.type_code IN ('BORONGAN','TRAINING');
  INSERT INTO employee_number_sequences(site_id,join_date,last_sequence)
  SELECT s.id,n.join_date,n.last_sequence FROM _smg_number_source n JOIN sites s ON s.employee_number_prefix=n.prefix
  ON DUPLICATE KEY UPDATE last_sequence=GREATEST(employee_number_sequences.last_sequence,VALUES(last_sequence));

  IF (SELECT COUNT(*) FROM employees WHERE current_site_id=v_site)<>__EMPLOYEE_COUNT__
    OR (SELECT COUNT(*) FROM employees e JOIN employee_statuses es ON es.id=e.employee_status_id WHERE es.code='ACTIVE' AND e.current_site_id=v_site)<>__ACTIVE_COUNT__
    OR (SELECT COUNT(*) FROM employee_contracts z JOIN employees e ON e.id=z.employee_id WHERE e.current_site_id=v_site)<>__CONTRACT_COUNT__
    OR (SELECT COUNT(*) FROM employee_contract_lifecycle_events z JOIN employee_contracts c ON c.id=z.contract_id JOIN employees e ON e.id=c.employee_id WHERE e.current_site_id=v_site)<>__CONTRACT_COUNT__
    OR (SELECT COUNT(*) FROM employee_shift_assignments z JOIN employees e ON e.id=z.employee_id WHERE e.current_site_id=v_site)<>__ACTIVE_COUNT__
    OR (SELECT COUNT(*) FROM employee_job_assignments z JOIN employees e ON e.id=z.employee_id WHERE e.current_site_id=v_site)<>__JOB_COUNT__
    OR (SELECT COUNT(*) FROM employee_employment_histories z JOIN employees e ON e.id=z.employee_id WHERE e.current_site_id=v_site)<>__ACTIVE_COUNT__ THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jumlah hasil import tidak sesuai; rollback.';
  END IF;
  SELECT COUNT(*) INTO v_bad FROM employees e JOIN _smg_source x ON x.uid=e.uid
    WHERE x.status_code='ACTIVE' AND (
      (SELECT COUNT(*) FROM employee_contracts c WHERE c.employee_id=e.id AND c.status='ACTIVE'
        AND c.start_date<='2026-12-07' AND (c.end_date IS NULL OR c.end_date>='2026-12-07'))<>1
      OR e.join_date IS NULL OR e.national_id_number IS NULL
    );
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: kelengkapan kontrak/barcode/NIK aktif tidak sesuai; rollback.'; END IF;
  SELECT COUNT(*) INTO v_bad FROM employees e JOIN _smg_source x ON x.uid=e.uid
    WHERE NOT(e.barcode<=>x.employee_number);
  IF v_bad<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: barcode kosong/berbeda dari ID sumber; periksa generated column/trigger.'; END IF;
  INSERT INTO employee_documents(uid,employee_id,document_type,name,file_id,external_url,document_number,status)
  SELECT d.uid,e.id,d.document_type,CONCAT(d.document_type,' Karyawan'),NULL,d.external_url,
    CASE WHEN d.document_type='KTP' THEN e.national_id_number ELSE e.family_card_number END,'ACTIVE'
  FROM _smg_doc_source d JOIN employees e ON e.uid=d.employee_uid;
  IF (SELECT COUNT(*) FROM employee_documents z JOIN employees e ON e.id=z.employee_id WHERE e.current_site_id=v_site)<>__DOCUMENT_COUNT__ THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='STOP: jumlah dokumen tidak sesuai; rollback.';
  END IF;
  INSERT INTO audit_logs(uid,module,action,table_name,record_uid,description,reason,after_data)
  VALUES(UUID(),'EMPLOYEES','OTHER','employees','__IMPORT_UID__','Owner-run import legacy Semarang per cutoff 5 Desember 2026.',
    'Seluruh data diarsipkan; __ACTIVE_COUNT__ aktif; baseline penempatan 7 Desember 2026, sumber cutoff 5 Desember 2026.',
    JSON_OBJECT('sourceHash','__SOURCE_HASH__','employees',__EMPLOYEE_COUNT__,'active',__ACTIVE_COUNT__,
      'contracts',__CONTRACT_COUNT__,'baseline','2026-12-07','reconstructedContracts',true));
  COMMIT; SET v_tx=0;
  SET SESSION SQL_SAFE_UPDATES=v_safe;
  DO RELEASE_LOCK('hris:employee-contract-number'); SET v_contract_lock=0;
  DO RELEASE_LOCK(v_lock_name); SET v_lock=0;
  SELECT 'SEMARANG_IMPORT_COMMITTED' result;
END$$
DELIMITER ;
CALL owner_semarang_refresh_import_20261207(@smg_expected_database,@smg_mode,@smg_backup_confirmed,@smg_writers_stopped);
DROP PROCEDURE IF EXISTS owner_semarang_refresh_import_20261207;
