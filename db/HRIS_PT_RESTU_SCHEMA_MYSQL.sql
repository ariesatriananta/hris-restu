-- ============================================================================
-- HRIS PT RESTU SEJATI INTI ABADI
-- Database Schema - Termin 1
-- MySQL 8.0+ | InnoDB | utf8mb4 | Asia/Jakarta
-- ============================================================================
-- Catatan implementasi:
-- 1. id  : primary key internal untuk relasi dan performa.
-- 2. uid : identifier publik. Aplikasi wajib mengisi UUID untuk setiap record.
-- 3. created_by / updated_by secara logis mengacu ke users.id. Kolom audit tidak
--    diberi foreign key agar histori tetap utuh saat akun dinonaktifkan/dihapus.
-- 4. Timestamp teknis DATETIME(3) disimpan UTC (koneksi +00:00).
--    DATE/TIME bisnis serta wall-clock Attendance/Produksi mengikuti WIB eksplisit.
--    API memberi offset/Z; UI dan filter hari memakai Asia/Jakarta.
-- 5. Semua nominal uang menggunakan DECIMAL, bukan FLOAT/DOUBLE.
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS hris_pt_restu
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE hris_pt_restu;

-- ============================================================================
-- A. ORGANISASI, OTORISASI, DAN KONFIGURASI
-- ============================================================================

CREATE TABLE sites (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(20) NOT NULL,
  employee_number_prefix CHAR(3) NOT NULL,
  name VARCHAR(100) NOT NULL,
  address TEXT NULL,
  city VARCHAR(100) NULL,
  province VARCHAR(100) NULL,
  phone VARCHAR(30) NULL,
  timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Jakarta',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sites_uid (uid),
  UNIQUE KEY uq_sites_code (code),
  UNIQUE KEY uq_sites_employee_number_prefix (employee_number_prefix),
  KEY idx_sites_active (is_active),
  CONSTRAINT chk_sites_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_number_sequences (
  site_id BIGINT UNSIGNED NOT NULL,
  join_date DATE NOT NULL,
  last_sequence SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (site_id, join_date),
  CONSTRAINT chk_employee_number_sequence CHECK (last_sequence BETWEEN 0 AND 999),
  CONSTRAINT fk_employee_number_sequences_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_uid (uid),
  UNIQUE KEY uq_roles_code (code),
  CONSTRAINT chk_roles_system CHECK (is_system IN (0, 1)),
  CONSTRAINT chk_roles_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(100) NOT NULL,
  module VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  description VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_uid (uid),
  UNIQUE KEY uq_permissions_code (code),
  KEY idx_permissions_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_role_permissions_uid (uid),
  UNIQUE KEY uq_role_permissions_pair (role_id, permission_id),
  KEY idx_role_permissions_permission (permission_id),
  CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles (id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_permission FOREIGN KEY (permission_id) REFERENCES permissions (id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  username VARCHAR(100) NOT NULL,
  email VARCHAR(191) NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  failed_login_attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  last_login_at DATETIME(3) NULL,
  password_changed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_uid (uid),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_status (status),
  CONSTRAINT chk_users_status CHECK (status IN ('ACTIVE', 'INACTIVE', 'LOCKED')),
  CONSTRAINT chk_users_change_password CHECK (must_change_password IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_roles_uid (uid),
  UNIQUE KEY uq_user_roles_pair (user_id, role_id),
  KEY idx_user_roles_role (role_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_site_access (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_site_access_uid (uid),
  UNIQUE KEY uq_user_site_access_pair (user_id, site_id),
  KEY idx_user_site_access_site (site_id),
  CONSTRAINT chk_user_site_default CHECK (is_default IN (0, 1)),
  CONSTRAINT fk_user_site_access_user FOREIGN KEY (user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_user_site_access_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  refresh_token_hash VARCHAR(255) NOT NULL,
  device_name VARCHAR(150) NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(500) NULL,
  expires_at DATETIME(3) NOT NULL,
  last_used_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  revoke_reason VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_sessions_uid (uid),
  UNIQUE KEY uq_user_sessions_token_hash (refresh_token_hash),
  KEY idx_user_sessions_user_active (user_id, revoked_at, expires_at),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE system_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NULL,
  setting_key VARCHAR(100) NOT NULL,
  scope_key VARCHAR(150) GENERATED ALWAYS AS (
    CONCAT(COALESCE(CAST(site_id AS CHAR), 'GLOBAL'), ':', setting_key)
  ) STORED,
  setting_value JSON NOT NULL,
  description VARCHAR(255) NULL,
  is_secret TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_system_settings_uid (uid),
  UNIQUE KEY uq_system_settings_scope (scope_key),
  KEY idx_system_settings_key (setting_key),
  CONSTRAINT chk_system_settings_secret CHECK (is_secret IN (0, 1)),
  CONSTRAINT fk_system_settings_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE cron_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  job_code VARCHAR(50) NOT NULL,
  business_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL,
  summary JSON NULL,
  error_message VARCHAR(500) NULL,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cron_runs_uid (uid),
  KEY idx_cron_runs_job_started (job_code, started_at),
  KEY idx_cron_runs_status_date (status, business_date),
  CONSTRAINT chk_cron_runs_status CHECK (status IN ('RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- B. MASTER ORGANISASI DAN KARYAWAN
-- ============================================================================

CREATE TABLE departments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_departments_uid (uid),
  UNIQUE KEY uq_departments_site_code (site_id, code),
  KEY idx_departments_site_active (site_id, is_active),
  CONSTRAINT chk_departments_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_departments_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE positions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  category VARCHAR(20) NOT NULL DEFAULT 'PRODUCTION',
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_positions_uid (uid),
  UNIQUE KEY uq_positions_code (code),
  KEY idx_positions_category_active (category, is_active),
  CONSTRAINT chk_positions_category CHECK (category IN ('PRODUCTION', 'STAFF', 'MANAGEMENT')),
  CONSTRAINT chk_positions_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE work_groups (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  leader_name VARCHAR(150) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_work_groups_uid (uid),
  UNIQUE KEY uq_work_groups_site_code (site_id, code),
  KEY idx_work_groups_department (department_id),
  CONSTRAINT chk_work_groups_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_work_groups_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_work_groups_department FOREIGN KEY (department_id) REFERENCES departments (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_modules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  production_category VARCHAR(20) NULL DEFAULT 'REGULER',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_modules_uid (uid),
  UNIQUE KEY uq_production_modules_site_code (site_id, code),
  KEY idx_production_modules_site_active (site_id, is_active),
  CONSTRAINT chk_production_module_category CHECK (production_category IS NULL OR production_category IN ('REGULER','PREMIUM')),
  CONSTRAINT chk_production_modules_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_production_modules_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_module_category_histories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(20) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_prod_module_category_uid (uid),
  UNIQUE KEY uq_prod_module_category_start (module_id,effective_from),
  KEY idx_prod_module_category_dates (module_id,effective_from,effective_to),
  CONSTRAINT chk_prod_module_category CHECK (category IN ('REGULER','PREMIUM')),
  CONSTRAINT chk_prod_module_category_dates CHECK (effective_to IS NULL OR effective_to>=effective_from),
  CONSTRAINT fk_prod_module_category_master FOREIGN KEY (module_id) REFERENCES production_modules(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_production_module_access (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  production_module_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_production_module_access_uid (uid),
  UNIQUE KEY uq_user_production_module_access_user_module (user_id,production_module_id),
  KEY idx_user_production_module_access_module (production_module_id),
  CONSTRAINT fk_user_production_module_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_user_production_module_access_module FOREIGN KEY (production_module_id) REFERENCES production_modules(id) ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_sections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_sections_uid (uid),
  UNIQUE KEY uq_production_sections_code (code),
  KEY idx_production_sections_active (is_active),
  CONSTRAINT chk_production_sections_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_module_sections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  production_module_id BIGINT UNSIGNED NOT NULL,
  production_section_id BIGINT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_module_sections_uid (uid),
  UNIQUE KEY uq_production_module_sections_pair (production_module_id, production_section_id),
  KEY idx_production_module_sections_module_active (production_module_id, is_active),
  CONSTRAINT chk_production_module_sections_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_production_module_sections_module FOREIGN KEY (production_module_id) REFERENCES production_modules (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_module_sections_section FOREIGN KEY (production_section_id) REFERENCES production_sections (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  payroll_basis VARCHAR(20) NOT NULL,
  pay_frequency VARCHAR(20) NOT NULL DEFAULT 'WEEKLY',
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_types_uid (uid),
  UNIQUE KEY uq_employee_types_code (code),
  CONSTRAINT chk_employee_types_basis CHECK (payroll_basis IN ('PIECE_RATE', 'MONTHLY', 'TIME_BASED')),
  CONSTRAINT chk_employee_types_frequency CHECK (pay_frequency IN ('WEEKLY','MONTHLY')),
  CONSTRAINT chk_employee_types_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_statuses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  allows_attendance TINYINT(1) NOT NULL DEFAULT 1,
  allows_production TINYINT(1) NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_statuses_uid (uid),
  UNIQUE KEY uq_employee_statuses_code (code),
  CONSTRAINT chk_employee_statuses_attendance CHECK (allows_attendance IN (0, 1)),
  CONSTRAINT chk_employee_statuses_production CHECK (allows_production IN (0, 1)),
  CONSTRAINT chk_employee_statuses_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contract_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_contract_types_uid (uid),
  UNIQUE KEY uq_contract_types_code (code),
  CONSTRAINT chk_contract_types_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employees (
  identity_uid CHAR(36) NULL,
  previous_employee_id BIGINT UNSIGNED NULL,
  is_pocokan TINYINT(1) NOT NULL DEFAULT 0,
  origin_factory VARCHAR(150) NULL,
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_number VARCHAR(50) NOT NULL,
  barcode VARCHAR(100) GENERATED ALWAYS AS (employee_number) STORED,
  employee_type_id BIGINT UNSIGNED NOT NULL,
  employee_status_id BIGINT UNSIGNED NOT NULL,
  current_site_id BIGINT UNSIGNED NOT NULL,
  current_department_id BIGINT UNSIGNED NULL,
  current_position_id BIGINT UNSIGNED NULL,
  current_work_group_id BIGINT UNSIGNED NULL,
  current_production_module_section_id BIGINT UNSIGNED NULL,
  full_name VARCHAR(150) NOT NULL,
  nickname VARCHAR(100) NULL,
  national_id_number VARCHAR(30) NULL,
  family_card_number VARCHAR(30) NULL,
  gender VARCHAR(10) NOT NULL,
  birth_place VARCHAR(100) NULL,
  birth_date DATE NULL,
  marital_status VARCHAR(20) NULL,
  religion VARCHAR(30) NULL,
  education_level VARCHAR(30) NULL,
  address TEXT NULL,
  rtrw VARCHAR(7) NULL,
  kelurahan VARCHAR(100) NULL,
  kecamatan VARCHAR(100) NULL,
  city VARCHAR(100) NULL,
  province VARCHAR(100) NULL,
  postal_code VARCHAR(10) NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(191) NULL,
  emergency_contact_name VARCHAR(150) NULL,
  emergency_contact_phone VARCHAR(30) NULL,
  emergency_contact_relation VARCHAR(50) NULL,
  bank_name VARCHAR(100) NULL,
  bank_account_number VARCHAR(50) NULL,
  bank_account_name VARCHAR(150) NULL,
  tax_number VARCHAR(30) NULL,
  bpjs_health_number VARCHAR(30) NULL,
  bpjs_employment_number VARCHAR(30) NULL,
  join_date DATE NULL DEFAULT NULL COMMENT 'NULL only for owner-imported legacy archives with unknown join date; normal registration requires a date.',
  join_date_training DATE NULL,
  join_date_borong DATE NULL,
  permanent_date DATE NULL,
  resign_date DATE NULL,
  resign_reason VARCHAR(255) NULL,
  photo_file_id BIGINT UNSIGNED NULL COMMENT 'Logical reference to files.id; FK added after files table exists is intentionally omitted.',
  notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employees_uid (uid),
  UNIQUE KEY uq_employees_number (employee_number),
  UNIQUE KEY uq_employees_barcode (barcode),
  UNIQUE KEY uq_employees_previous (previous_employee_id),
  KEY idx_employees_identity (identity_uid),
  KEY idx_employees_email (email),
  KEY idx_employees_national_id (national_id_number),
  KEY idx_employees_site_status (current_site_id, employee_status_id),
  KEY idx_employees_department (current_department_id),
  KEY idx_employees_position (current_position_id),
  KEY idx_employees_work_group (current_work_group_id),
  KEY idx_employees_production_module_section (current_production_module_section_id),
  KEY idx_employees_type (employee_type_id),
  KEY idx_employees_name (full_name),
  CONSTRAINT chk_employees_gender CHECK (gender IN ('MALE', 'FEMALE', 'LAKI-LAKI', 'PEREMPUAN')),
  CONSTRAINT chk_employees_marital CHECK (marital_status IS NULL OR marital_status IN ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'BELUM_KAWIN', 'KAWIN', 'CERAI_HIDUP', 'CERAI_MATI')),
  CONSTRAINT chk_employees_education_level CHECK (education_level IS NULL OR education_level IN ('NO_SCHOOLING','NOT_COMPLETED_PRIMARY','PRIMARY','JUNIOR_SECONDARY','SENIOR_SECONDARY','DIPLOMA_I_II','DIPLOMA_III','DIPLOMA_IV_BACHELOR','MASTER','DOCTORATE')),
  CONSTRAINT chk_employees_rtrw CHECK (rtrw IS NULL OR rtrw REGEXP '^[0-9]{3}/[0-9]{3}$'),
  CONSTRAINT chk_employees_training_join_date CHECK (join_date_training IS NULL OR join_date_training >= join_date OR (join_date_borong IS NOT NULL AND join_date_borong=join_date)),
  CONSTRAINT chk_employees_join_phase_order CHECK (join_date_training IS NULL OR join_date_borong IS NULL OR join_date_training<=join_date_borong),
  CONSTRAINT chk_employees_borong_join_date CHECK (join_date_borong IS NULL OR join_date_borong >= join_date),
  CONSTRAINT chk_employees_dates CHECK (resign_date IS NULL OR resign_date >= join_date),
  CONSTRAINT fk_employees_type FOREIGN KEY (employee_type_id) REFERENCES employee_types (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employees_previous FOREIGN KEY (previous_employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employees_status FOREIGN KEY (employee_status_id) REFERENCES employee_statuses (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employees_site FOREIGN KEY (current_site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employees_department FOREIGN KEY (current_department_id) REFERENCES departments (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employees_position FOREIGN KEY (current_position_id) REFERENCES positions (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employees_work_group FOREIGN KEY (current_work_group_id) REFERENCES work_groups (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employees_production_module_section FOREIGN KEY (current_production_module_section_id) REFERENCES production_module_sections (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Identifier ownership survives corrections; standalone administrative deletion releases its claims.
CREATE TABLE employee_identity_keys (
  kind ENUM('NIK','EMAIL') NOT NULL,
  value VARCHAR(191) NOT NULL,
  identity_uid CHAR(36) NOT NULL,
  UNIQUE KEY uq_employee_identity_key (kind,value),
  KEY idx_employee_identity_keys_identity (identity_uid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_employment_histories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NULL,
  position_id BIGINT UNSIGNED NULL,
  work_group_id BIGINT UNSIGNED NULL,
  production_module_section_id BIGINT UNSIGNED NULL,
  employee_type_id BIGINT UNSIGNED NOT NULL,
  employee_status_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  change_type VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100) NULL,
  reason VARCHAR(255) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_employment_histories_uid (uid),
  KEY idx_employment_history_employee_date (employee_id, effective_from, effective_to),
  KEY idx_employment_history_site (site_id),
  KEY idx_employment_history_site_dates_employee (site_id, effective_from, effective_to, employee_id),
  CONSTRAINT chk_employment_history_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_employment_history_change CHECK (change_type IN ('INITIAL', 'TRANSFER', 'PROMOTION', 'DEMOTION', 'STATUS_CHANGE', 'TYPE_CHANGE', 'DEPARTMENT_CHANGE', 'GROUP_CHANGE', 'PRODUCTION_ASSIGNMENT_CHANGE', 'OTHER')),
  CONSTRAINT fk_employment_history_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employment_history_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employment_history_department FOREIGN KEY (department_id) REFERENCES departments (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employment_history_position FOREIGN KEY (position_id) REFERENCES positions (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employment_history_group FOREIGN KEY (work_group_id) REFERENCES work_groups (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employment_history_production_module_section FOREIGN KEY (production_module_section_id) REFERENCES production_module_sections (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employment_history_type FOREIGN KEY (employee_type_id) REFERENCES employee_types (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employment_history_status FOREIGN KEY (employee_status_id) REFERENCES employee_statuses (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE scheduled_employee_mutations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  base_history_id BIGINT UNSIGNED NOT NULL,
  target_site_id BIGINT UNSIGNED NOT NULL,
  target_department_id BIGINT UNSIGNED NULL,
  target_position_id BIGINT UNSIGNED NULL,
  target_work_group_id BIGINT UNSIGNED NULL,
  target_production_module_section_id BIGINT UNSIGNED NULL,
  target_employee_type_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  change_type VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100) NULL,
  reason VARCHAR(255) NULL,
  notes TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
  failure_reason VARCHAR(500) NULL,
  applied_at DATETIME(3) NULL,
  cancelled_at DATETIME(3) NULL,
  open_employee_id BIGINT UNSIGNED GENERATED ALWAYS AS (
    CASE WHEN status IN ('SCHEDULED', 'FAILED') THEN employee_id ELSE NULL END
  ) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scheduled_employee_mutations_uid (uid),
  UNIQUE KEY uq_scheduled_employee_mutations_open_employee (open_employee_id),
  KEY idx_scheduled_employee_mutations_due (status, effective_from),
  KEY idx_scheduled_employee_mutations_employee (employee_id, effective_from),
  KEY idx_scheduled_employee_mutations_site (target_site_id),
  CONSTRAINT chk_scheduled_employee_mutations_status CHECK (status IN ('SCHEDULED', 'APPLIED', 'FAILED', 'CANCELLED')),
  CONSTRAINT chk_scheduled_employee_mutations_change CHECK (change_type IN ('TRANSFER', 'PROMOTION', 'DEMOTION', 'TYPE_CHANGE', 'DEPARTMENT_CHANGE', 'GROUP_CHANGE', 'PRODUCTION_ASSIGNMENT_CHANGE', 'OTHER')),
  CONSTRAINT fk_scheduled_employee_mutation_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_scheduled_employee_mutation_base_history FOREIGN KEY (base_history_id) REFERENCES employee_employment_histories (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_scheduled_employee_mutation_site FOREIGN KEY (target_site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_scheduled_employee_mutation_department FOREIGN KEY (target_department_id) REFERENCES departments (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_mutation_position FOREIGN KEY (target_position_id) REFERENCES positions (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_mutation_work_group FOREIGN KEY (target_work_group_id) REFERENCES work_groups (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_mutation_production_mapping FOREIGN KEY (target_production_module_section_id) REFERENCES production_module_sections (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_mutation_type FOREIGN KEY (target_employee_type_id) REFERENCES employee_types (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_scheduled_employee_mutation_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_mutation_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_contracts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  contract_number VARCHAR(100) NOT NULL,
  contract_type_id BIGINT UNSIGNED NOT NULL,
  sequence_number SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  start_date DATE NOT NULL,
  end_date DATE NULL,
  signed_date DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  terminated_at DATE NULL,
  termination_reason VARCHAR(500) NULL,
  position_name_snapshot VARCHAR(150) NULL,
  site_name_snapshot VARCHAR(150) NULL,
  salary_or_rate_notes VARCHAR(255) NULL,
  terms_json JSON NULL,
  issued_file_id BIGINT UNSIGNED NULL,
  notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_contracts_uid (uid),
  UNIQUE KEY uq_employee_contracts_number (contract_number),
  KEY idx_employee_contracts_employee_dates (employee_id, start_date, end_date),
  KEY idx_employee_contracts_type (contract_type_id),
  KEY idx_employee_contracts_status (status),
  CONSTRAINT chk_employee_contracts_status CHECK (status IN ('DRAFT', 'SCHEDULED', 'ACTIVE', 'EXPIRED', 'TERMINATED', 'CANCELLED')),
  CONSTRAINT chk_employee_contracts_dates CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT fk_employee_contracts_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_contracts_type FOREIGN KEY (contract_type_id) REFERENCES contract_types (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_contract_lifecycle_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  contract_id BIGINT UNSIGNED NOT NULL,
  from_status VARCHAR(20) NULL,
  to_status VARCHAR(20) NOT NULL,
  effective_date DATE NOT NULL,
  reason VARCHAR(500) NULL,
  source VARCHAR(20) NOT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id), UNIQUE KEY uq_employee_contract_lifecycle_events_uid (uid),
  KEY idx_contract_lifecycle_contract_date (contract_id, effective_date),
  CONSTRAINT chk_contract_lifecycle_source CHECK (source IN ('MANUAL', 'CRON')),
  CONSTRAINT fk_contract_lifecycle_contract FOREIGN KEY (contract_id) REFERENCES employee_contracts (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_contract_lifecycle_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE scheduled_employee_status_changes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  contract_id BIGINT UNSIGNED NULL,
  action VARCHAR(20) NOT NULL,
  effective_date DATE NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
  failure_reason VARCHAR(500) NULL,
  applied_at DATETIME(3) NULL,
  cancelled_at DATETIME(3) NULL,
  open_employee_id BIGINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN status IN ('SCHEDULED', 'FAILED') THEN employee_id ELSE NULL END) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scheduled_employee_status_changes_uid (uid),
  UNIQUE KEY uq_scheduled_employee_status_changes_open_employee (open_employee_id),
  KEY idx_scheduled_employee_status_changes_due (status, effective_date),
  KEY idx_scheduled_employee_status_changes_employee (employee_id, effective_date),
  CONSTRAINT chk_scheduled_employee_status_changes_action CHECK (action IN ('TERMINATE', 'RESIGN')),
  CONSTRAINT chk_scheduled_employee_status_changes_status CHECK (status IN ('SCHEDULED', 'APPLIED', 'FAILED', 'CANCELLED')),
  CONSTRAINT fk_scheduled_employee_status_change_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_scheduled_employee_status_change_contract FOREIGN KEY (contract_id) REFERENCES employee_contracts(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_status_change_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scheduled_employee_status_change_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_salary_histories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  basic_salary DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  currency CHAR(3) NOT NULL DEFAULT 'IDR',
  reason VARCHAR(255) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_salary_histories_uid (uid),
  UNIQUE KEY uq_employee_salary_employee (employee_id),
  CONSTRAINT chk_employee_salary_nonnegative CHECK (basic_salary >= 0),
  CONSTRAINT chk_employee_salary_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_employee_salary_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_salary_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE site_minimum_wages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  wage_year SMALLINT UNSIGNED NOT NULL,
  amount DECIMAL(18,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'IDR',
  regulation_reference VARCHAR(255) NULL,
  notes VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_site_minimum_wages_uid (uid),
  UNIQUE KEY uq_site_minimum_wages_site_year (site_id,wage_year),
  KEY idx_site_minimum_wages_year_status (wage_year,status,site_id),
  CONSTRAINT chk_site_minimum_wages_year CHECK (wage_year BETWEEN 2000 AND 2100),
  CONSTRAINT chk_site_minimum_wages_amount CHECK (amount>0),
  CONSTRAINT chk_site_minimum_wages_currency CHECK (currency='IDR'),
  CONSTRAINT chk_site_minimum_wages_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_site_minimum_wages_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_site_minimum_wages_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_site_minimum_wages_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_site_minimum_wages_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE site_minimum_wage_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_minimum_wage_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_site_minimum_wage_revisions_uid (uid),
  UNIQUE KEY uq_site_minimum_wage_revisions_idempotency (idempotency_key),
  KEY idx_site_minimum_wage_revisions_master (site_minimum_wage_id,revised_at),
  CONSTRAINT chk_site_minimum_wage_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION','REACTIVATION')),
  CONSTRAINT fk_site_minimum_wage_revision_master FOREIGN KEY (site_minimum_wage_id) REFERENCES site_minimum_wages(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_site_minimum_wage_revision_user FOREIGN KEY (revised_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_bpjs_policies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  policy_year SMALLINT UNSIGNED NOT NULL,
  health_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  health_employer_rate DECIMAL(7,4) NOT NULL DEFAULT 4.0000,
  health_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  health_employee_rate DECIMAL(7,4) NOT NULL DEFAULT 1.0000,
  jht_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jht_employer_rate DECIMAL(7,4) NOT NULL DEFAULT 3.7000,
  jht_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jht_employee_rate DECIMAL(7,4) NOT NULL DEFAULT 2.0000,
  jkk_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jkk_employer_rate DECIMAL(7,4) NOT NULL DEFAULT 0.5400,
  jkm_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jkm_employer_rate DECIMAL(7,4) NOT NULL DEFAULT 0.3000,
  jp_employer_enabled TINYINT(1) NOT NULL DEFAULT 0,
  jp_employer_rate DECIMAL(7,4) NOT NULL DEFAULT 2.0000,
  jp_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jp_employee_rate DECIMAL(7,4) NOT NULL DEFAULT 1.0000,
  health_wage_ceiling DECIMAL(18,2) NULL,
  jp_wage_ceiling DECIMAL(18,2) NULL,
  rounding_unit INT UNSIGNED NOT NULL DEFAULT 1000,
  regulation_reference VARCHAR(255) NULL,
  notes VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_bpjs_policies_uid (uid),
  UNIQUE KEY uq_payroll_bpjs_policies_year (policy_year),
  KEY idx_payroll_bpjs_policies_status (status,policy_year),
  CONSTRAINT chk_payroll_bpjs_policy_year CHECK (policy_year BETWEEN 2000 AND 2100),
  CONSTRAINT chk_payroll_bpjs_policy_flags CHECK (health_employer_enabled IN (0,1) AND health_employee_enabled IN (0,1) AND jht_employer_enabled IN (0,1) AND jht_employee_enabled IN (0,1) AND jkk_employer_enabled IN (0,1) AND jkm_employer_enabled IN (0,1) AND jp_employer_enabled IN (0,1) AND jp_employee_enabled IN (0,1)),
  CONSTRAINT chk_payroll_bpjs_policy_rates CHECK (health_employer_rate BETWEEN 0 AND 100 AND health_employee_rate BETWEEN 0 AND 100 AND jht_employer_rate BETWEEN 0 AND 100 AND jht_employee_rate BETWEEN 0 AND 100 AND jkk_employer_rate BETWEEN 0 AND 100 AND jkm_employer_rate BETWEEN 0 AND 100 AND jp_employer_rate BETWEEN 0 AND 100 AND jp_employee_rate BETWEEN 0 AND 100),
  CONSTRAINT chk_payroll_bpjs_policy_rounding CHECK (rounding_unit BETWEEN 1 AND 1000000),
  CONSTRAINT chk_payroll_bpjs_policy_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_payroll_bpjs_policy_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_payroll_bpjs_policy_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_payroll_bpjs_policy_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_bpjs_policy_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_bpjs_policy_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NOT NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_bpjs_policy_revisions_uid (uid),
  UNIQUE KEY uq_payroll_bpjs_policy_revisions_idempotency (idempotency_key),
  KEY idx_payroll_bpjs_policy_revisions_master (payroll_bpjs_policy_id,revised_at),
  CONSTRAINT chk_payroll_bpjs_policy_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION','REACTIVATION')),
  CONSTRAINT fk_payroll_bpjs_policy_revision_master FOREIGN KEY (payroll_bpjs_policy_id) REFERENCES payroll_bpjs_policies(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_bpjs_policy_revision_user FOREIGN KEY (revised_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Legacy: dipertahankan untuk referensi snapshot Payroll sebelum JKK global.
CREATE TABLE site_bpjs_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  setting_year SMALLINT UNSIGNED NOT NULL,
  site_minimum_wage_id BIGINT UNSIGNED NOT NULL,
  jkk_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jkk_employer_rate DECIMAL(7,4) NOT NULL DEFAULT 0.5400,
  notes VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_site_bpjs_settings_uid (uid),
  UNIQUE KEY uq_site_bpjs_settings_site_year (site_id,setting_year),
  KEY idx_site_bpjs_settings_status (status,setting_year,site_id),
  KEY idx_site_bpjs_settings_umk (site_minimum_wage_id),
  CONSTRAINT chk_site_bpjs_setting_year CHECK (setting_year BETWEEN 2000 AND 2100),
  CONSTRAINT chk_site_bpjs_setting_jkk CHECK (jkk_employer_enabled IN (0,1) AND jkk_employer_rate BETWEEN 0 AND 100),
  CONSTRAINT chk_site_bpjs_setting_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_site_bpjs_setting_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_site_bpjs_setting_umk FOREIGN KEY (site_minimum_wage_id) REFERENCES site_minimum_wages(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_site_bpjs_setting_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_site_bpjs_setting_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_site_bpjs_setting_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE site_bpjs_setting_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_bpjs_setting_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NOT NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_site_bpjs_setting_revisions_uid (uid),
  UNIQUE KEY uq_site_bpjs_setting_revisions_idempotency (idempotency_key),
  KEY idx_site_bpjs_setting_revisions_master (site_bpjs_setting_id,revised_at),
  CONSTRAINT chk_site_bpjs_setting_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION','REACTIVATION')),
  CONSTRAINT fk_site_bpjs_setting_revision_master FOREIGN KEY (site_bpjs_setting_id) REFERENCES site_bpjs_settings(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_site_bpjs_setting_revision_user FOREIGN KEY (revised_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_bpjs_enrollments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  configuration_mode VARCHAR(10) NOT NULL DEFAULT 'GLOBAL',
  health_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  health_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jht_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jht_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jkk_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jkm_employer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  jp_employer_enabled TINYINT(1) NOT NULL DEFAULT 0,
  jp_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  reason VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_bpjs_enrollments_uid (uid),
  UNIQUE KEY uq_employee_bpjs_enrollments_employee (employee_id),
  CONSTRAINT chk_employee_bpjs_enrollment_component_flags CHECK (
    configuration_mode IN ('GLOBAL','CUSTOM')
    AND health_employer_enabled IN (0,1) AND health_employee_enabled IN (0,1)
    AND jht_employer_enabled IN (0,1) AND jht_employee_enabled IN (0,1)
    AND jkk_employer_enabled IN (0,1) AND jkm_employer_enabled IN (0,1)
    AND jp_employer_enabled IN (0,1) AND jp_employee_enabled IN (0,1)
  ),
  CONSTRAINT fk_employee_bpjs_enrollment_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_bpjs_enrollment_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_employee_bpjs_enrollment_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_bpjs_enrollment_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_bpjs_enrollment_id BIGINT UNSIGNED NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NOT NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_bpjs_enrollment_revisions_uid (uid),
  UNIQUE KEY uq_employee_bpjs_enrollment_revisions_idempotency (idempotency_key),
  KEY idx_employee_bpjs_enrollment_revisions_master (employee_bpjs_enrollment_id,revised_at),
  CONSTRAINT fk_employee_bpjs_enrollment_revision_master FOREIGN KEY (employee_bpjs_enrollment_id) REFERENCES employee_bpjs_enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_bpjs_enrollment_revision_user FOREIGN KEY (revised_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_policy_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  employee_type_code VARCHAR(30) NOT NULL,
  wage_basis VARCHAR(20) NOT NULL,
  pay_frequency VARCHAR(20) NOT NULL,
  cutoff_type VARCHAR(20) NOT NULL,
  cutoff_day TINYINT UNSIGNED NULL,
  week_starts_on TINYINT UNSIGNED NOT NULL DEFAULT 1,
  prorate_basis VARCHAR(30) NOT NULL,
  attendance_pay_rule VARCHAR(30) NOT NULL,
  deduction_divisor VARCHAR(30) NOT NULL,
  rounding_mode VARCHAR(20) NOT NULL DEFAULT 'HALF_UP',
  rounding_scale TINYINT UNSIGNED NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'IDR',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  notes VARCHAR(500) NULL,
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_policy_versions_uid (uid),
  UNIQUE KEY uq_payroll_policy_scope (site_id,employee_type_code),
  CONSTRAINT chk_payroll_policy_employee_type CHECK (employee_type_code IN ('BORONGAN','HARIAN','BULANAN','TRAINING')),
  CONSTRAINT chk_payroll_policy_basis CHECK (wage_basis IN ('PIECE_RATE','TIME_BASED')),
  CONSTRAINT chk_payroll_policy_frequency CHECK (pay_frequency IN ('WEEKLY','MONTHLY')),
  CONSTRAINT chk_payroll_policy_currency CHECK (currency='IDR'),
  CONSTRAINT chk_payroll_policy_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_payroll_policy_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_policy_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_policy_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_policy_version_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_policy_revisions_uid (uid),
  UNIQUE KEY uq_payroll_policy_revisions_idempotency (idempotency_key),
  KEY idx_payroll_policy_revisions_policy (payroll_policy_version_id,revised_at),
  CONSTRAINT chk_payroll_policy_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION','REACTIVATION')),
  CONSTRAINT fk_payroll_policy_revision_policy FOREIGN KEY (payroll_policy_version_id) REFERENCES payroll_policy_versions(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_daily_rate_histories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  employee_type_code VARCHAR(30) NOT NULL,
  daily_rate DECIMAL(18,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'IDR',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  notes VARCHAR(500) NULL,
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_daily_rate_uid (uid),
  UNIQUE KEY uq_employee_daily_rate_employee (employee_id),
  KEY idx_employee_daily_rate_site_type (site_id,employee_type_code,status),
  CONSTRAINT chk_employee_daily_rate_type CHECK (employee_type_code IN ('HARIAN','TRAINING')),
  CONSTRAINT chk_employee_daily_rate_amount CHECK (daily_rate>0),
  CONSTRAINT chk_employee_daily_rate_currency CHECK (currency='IDR'),
  CONSTRAINT chk_employee_daily_rate_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_employee_daily_rate_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_daily_rate_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_daily_rate_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_daily_rate_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_daily_rate_history_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_daily_rate_revisions_uid (uid),
  UNIQUE KEY uq_employee_daily_rate_revisions_idempotency (idempotency_key),
  KEY idx_employee_daily_rate_revisions_rate (employee_daily_rate_history_id,revised_at),
  CONSTRAINT chk_employee_daily_rate_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION','REACTIVATION')),
  CONSTRAINT fk_employee_daily_rate_revision_rate FOREIGN KEY (employee_daily_rate_history_id) REFERENCES employee_daily_rate_histories(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_salary_history_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_salary_history_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NULL,
  after_data JSON NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_salary_history_revisions_uid (uid),
  UNIQUE KEY uq_employee_salary_history_revisions_idempotency (idempotency_key),
  KEY idx_employee_salary_history_revisions_salary (employee_salary_history_id,revised_at),
  CONSTRAINT chk_employee_salary_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION','REACTIVATION')),
  CONSTRAINT fk_employee_salary_revision_salary FOREIGN KEY (employee_salary_history_id) REFERENCES employee_salary_histories(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- C. FILE DAN DOKUMEN
-- ============================================================================

CREATE TABLE files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  storage_provider VARCHAR(20) NOT NULL DEFAULT 'LOCAL',
  storage_path VARCHAR(500) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(150) NOT NULL,
  extension VARCHAR(20) NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  checksum_sha256 CHAR(64) NULL,
  visibility VARCHAR(20) NOT NULL DEFAULT 'PRIVATE',
  uploaded_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_files_uid (uid),
  UNIQUE KEY uq_files_storage_path (storage_provider, storage_path),
  KEY idx_files_checksum (checksum_sha256),
  CONSTRAINT chk_files_provider CHECK (storage_provider IN ('LOCAL', 'S3', 'MINIO')),
  CONSTRAINT chk_files_visibility CHECK (visibility IN ('PRIVATE', 'INTERNAL'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE employees
  ADD CONSTRAINT fk_employees_photo_file FOREIGN KEY (photo_file_id) REFERENCES files (id) ON UPDATE CASCADE ON DELETE SET NULL;

ALTER TABLE employee_contracts
  ADD CONSTRAINT fk_employee_contracts_file FOREIGN KEY (issued_file_id) REFERENCES files (id) ON UPDATE CASCADE ON DELETE SET NULL;

-- ============================================================================
-- C1. REKRUTMEN DAN FORM DATA PELAMAR
-- ============================================================================

CREATE TABLE recruitment_candidates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  application_number VARCHAR(40) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  national_id_number CHAR(16) NULL,
  family_card_number CHAR(16) NULL,
  gender VARCHAR(10) NOT NULL,
  birth_place VARCHAR(100) NULL,
  birth_date DATE NULL,
  education_level VARCHAR(30) NULL,
  address TEXT NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(191) NULL,
  privacy_consent_at DATETIME(3) NULL,
  privacy_notice_version VARCHAR(30) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'NEW',
  active_national_id_number VARCHAR(16) GENERATED ALWAYS AS (
    CASE
      WHEN status IN ('NEW','IN_PROGRESS','PASSED','CONVERTED')
        THEN RTRIM(national_id_number)
      ELSE NULL
    END
  ) STORED,
  applicant_rejection_reason VARCHAR(500) NULL,
  internal_notes TEXT NULL,
  submitted_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
  legacy_import_json JSON NULL COMMENT 'Immutable owner-import snapshot; never accepted from public/HR payloads.',
  status_changed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  employee_id BIGINT UNSIGNED NULL,
  converted_at DATETIME(3) NULL,
  converted_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recruitment_candidates_uid (uid),
  UNIQUE KEY uq_recruitment_candidates_application_number (application_number),
  UNIQUE KEY uq_recruitment_candidates_idempotency (idempotency_key),
  UNIQUE KEY uq_recruitment_candidates_active_nik (active_national_id_number),
  UNIQUE KEY uq_recruitment_candidates_employee (employee_id),
  KEY idx_recruitment_candidates_site_status_submitted (site_id,status,submitted_at),
  KEY idx_recruitment_candidates_nik_history (national_id_number,submitted_at),
  KEY idx_recruitment_candidates_name (full_name),
  CONSTRAINT chk_recruitment_candidates_normal_required CHECK (legacy_import_json IS NOT NULL OR (
    national_id_number IS NOT NULL AND family_card_number IS NOT NULL AND birth_place IS NOT NULL
    AND birth_date IS NOT NULL AND address IS NOT NULL AND phone IS NOT NULL
    AND privacy_consent_at IS NOT NULL AND privacy_notice_version IS NOT NULL AND submitted_at IS NOT NULL)),
  CONSTRAINT chk_recruitment_candidates_nik CHECK (national_id_number REGEXP '^[0-9]{16}$'),
  CONSTRAINT chk_recruitment_candidates_kk CHECK (family_card_number REGEXP '^[0-9]{16}$'),
  CONSTRAINT chk_recruitment_candidates_gender CHECK (gender IN ('MALE','FEMALE')),
  CONSTRAINT chk_recruitment_candidates_education_level CHECK (education_level IS NULL OR education_level IN ('NO_SCHOOLING','NOT_COMPLETED_PRIMARY','PRIMARY','JUNIOR_SECONDARY','SENIOR_SECONDARY','DIPLOMA_I_II','DIPLOMA_III','DIPLOMA_IV_BACHELOR','MASTER','DOCTORATE')),
  CONSTRAINT chk_recruitment_candidates_phone CHECK (CHAR_LENGTH(TRIM(phone))>=8),
  CONSTRAINT chk_recruitment_candidates_privacy_version CHECK (CHAR_LENGTH(TRIM(privacy_notice_version))>=1),
  CONSTRAINT chk_recruitment_candidates_status CHECK (status IN ('NEW','IN_PROGRESS','PASSED','REJECTED','CONVERTED')),
  CONSTRAINT chk_recruitment_candidates_rejection CHECK (
    (status='REJECTED' AND applicant_rejection_reason IS NOT NULL
      AND CHAR_LENGTH(TRIM(applicant_rejection_reason))>=5)
    OR
    (status<>'REJECTED' AND applicant_rejection_reason IS NULL)
  ),
  CONSTRAINT chk_recruitment_candidates_conversion CHECK (
    (status='CONVERTED' AND converted_at IS NOT NULL)
    OR
    (status<>'CONVERTED' AND converted_at IS NULL)
  ),
  CONSTRAINT fk_recruitment_candidates_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_recruitment_candidates_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_recruitment_candidates_converted_by FOREIGN KEY (converted_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Provenance is immutable, including attempts to replace/clear it or add it by UPDATE.
CREATE TRIGGER recruitment_candidates_legacy_immutable BEFORE UPDATE ON recruitment_candidates
FOR EACH ROW SET NEW.legacy_import_json=OLD.legacy_import_json;

CREATE TABLE recruitment_candidate_files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  candidate_id BIGINT UNSIGNED NOT NULL,
  file_id BIGINT UNSIGNED NULL,
  external_url VARCHAR(1000) NULL,
  file_kind VARCHAR(20) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recruitment_candidate_files_uid (uid),
  UNIQUE KEY uq_recruitment_candidate_files_kind (candidate_id,file_kind),
  UNIQUE KEY uq_recruitment_candidate_files_file (file_id),
  KEY idx_recruitment_candidate_files_candidate (candidate_id),
  CONSTRAINT chk_recruitment_candidate_files_kind CHECK (file_kind IN ('PHOTO','KTP','KK')),
  CONSTRAINT chk_recruitment_candidate_files_source CHECK (
    (file_id IS NOT NULL AND external_url IS NULL) OR
    (file_id IS NULL AND external_url IS NOT NULL AND external_url REGEXP '^https://drive[.]google[.]com/file/d/[A-Za-z0-9_-]{10,200}/view([?]resourcekey=[A-Za-z0-9_-]{1,200})?$')),
  CONSTRAINT fk_recruitment_candidate_files_candidate FOREIGN KEY (candidate_id) REFERENCES recruitment_candidates(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_recruitment_candidate_files_file FOREIGN KEY (file_id) REFERENCES files(id) ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE recruitment_status_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  candidate_id BIGINT UNSIGNED NOT NULL,
  from_status VARCHAR(20) NULL,
  to_status VARCHAR(20) NOT NULL,
  event_source VARCHAR(20) NOT NULL,
  applicant_reason VARCHAR(500) NULL,
  internal_notes TEXT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recruitment_status_events_uid (uid),
  UNIQUE KEY uq_recruitment_status_events_idempotency (idempotency_key),
  KEY idx_recruitment_status_events_candidate (candidate_id,occurred_at),
  KEY idx_recruitment_status_events_actor (actor_user_id,occurred_at),
  CONSTRAINT chk_recruitment_status_events_from CHECK (from_status IS NULL OR from_status IN ('NEW','IN_PROGRESS','PASSED','REJECTED','CONVERTED')),
  CONSTRAINT chk_recruitment_status_events_to CHECK (to_status IN ('NEW','IN_PROGRESS','PASSED','REJECTED','CONVERTED')),
  CONSTRAINT chk_recruitment_status_events_source CHECK (event_source IN ('PUBLIC_SUBMISSION','HR_USER','SYSTEM')),
  CONSTRAINT chk_recruitment_status_events_rejection CHECK (
    (to_status='REJECTED' AND applicant_reason IS NOT NULL AND CHAR_LENGTH(TRIM(applicant_reason))>=5)
    OR to_status<>'REJECTED'
  ),
  CONSTRAINT fk_recruitment_status_events_candidate FOREIGN KEY (candidate_id) REFERENCES recruitment_candidates(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_recruitment_status_events_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE document_templates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NULL,
  code VARCHAR(50) NOT NULL,
  scope_code VARCHAR(100) GENERATED ALWAYS AS (
    CONCAT(COALESCE(CAST(site_id AS CHAR), 'GLOBAL'), ':', code)
  ) STORED,
  document_type VARCHAR(30) NOT NULL,
  name VARCHAR(150) NOT NULL,
  version_no INT UNSIGNED NOT NULL DEFAULT 1,
  template_format VARCHAR(20) NOT NULL DEFAULT 'HTML',
  template_content LONGTEXT NULL,
  template_file_id BIGINT UNSIGNED NULL,
  config_json JSON NULL,
  effective_from DATE NULL,
  effective_to DATE NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_document_templates_uid (uid),
  UNIQUE KEY uq_document_templates_version (scope_code, version_no),
  KEY idx_document_templates_type_active (document_type, is_active),
  CONSTRAINT chk_document_templates_type CHECK (document_type IN ('PKWT', 'ID_CARD', 'PAYSLIP', 'OTHER')),
  CONSTRAINT chk_document_templates_format CHECK (template_format IN ('HTML', 'DOCX', 'PDF')),
  CONSTRAINT chk_document_templates_active CHECK (is_active IN (0, 1)),
  CONSTRAINT chk_document_templates_dates CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from),
  CONSTRAINT fk_document_templates_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_document_templates_file FOREIGN KEY (template_file_id) REFERENCES files (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  document_type VARCHAR(50) NOT NULL,
  document_number VARCHAR(100) NULL,
  name VARCHAR(150) NOT NULL,
  file_id BIGINT UNSIGNED NULL,
  external_url VARCHAR(1000) NULL,
  issued_date DATE NULL,
  expiry_date DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_documents_uid (uid),
  KEY idx_employee_documents_employee_type (employee_id, document_type),
  KEY idx_employee_documents_expiry (expiry_date),
  CONSTRAINT chk_employee_documents_status CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED', 'ARCHIVED')),
  CONSTRAINT chk_employee_documents_source CHECK (
    (file_id IS NOT NULL AND external_url IS NULL)
    OR (file_id IS NULL AND external_url IS NOT NULL AND external_url LIKE 'https://drive.google.com/file/d/%')
  ),
  CONSTRAINT chk_employee_documents_dates CHECK (expiry_date IS NULL OR issued_date IS NULL OR expiry_date >= issued_date),
  CONSTRAINT fk_employee_documents_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  -- file_id is covered by CHECK; MariaDB disallows ON UPDATE CASCADE here.
  CONSTRAINT fk_employee_documents_file FOREIGN KEY (file_id) REFERENCES files (id) ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE generated_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NULL,
  document_template_id BIGINT UNSIGNED NULL,
  document_type VARCHAR(30) NOT NULL,
  reference_type VARCHAR(50) NULL,
  reference_id BIGINT UNSIGNED NULL,
  document_number VARCHAR(100) NULL,
  snapshot_data JSON NOT NULL,
  file_id BIGINT UNSIGNED NOT NULL,
  generated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  generated_by BIGINT UNSIGNED NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ISSUED',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_generated_documents_uid (uid),
  UNIQUE KEY uq_generated_documents_number (document_number),
  KEY idx_generated_documents_reference (reference_type, reference_id),
  KEY idx_generated_documents_employee (employee_id, document_type),
  CONSTRAINT chk_generated_documents_type CHECK (document_type IN ('PKWT', 'ID_CARD', 'PAYSLIP', 'OTHER')),
  CONSTRAINT chk_generated_documents_status CHECK (status IN ('ISSUED', 'REVOKED', 'ARCHIVED')),
  CONSTRAINT fk_generated_documents_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_generated_documents_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_generated_documents_template FOREIGN KEY (document_template_id) REFERENCES document_templates (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_generated_documents_file FOREIGN KEY (file_id) REFERENCES files (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- D. SHIFT DAN ATTENDANCE
-- ============================================================================

CREATE TABLE attendance_calendar_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  event_date DATE NOT NULL,
  event_type VARCHAR(30) NOT NULL,
  name VARCHAR(150) NOT NULL,
  source_document VARCHAR(255) NULL,
  source_url VARCHAR(500) NULL,
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  active_key TINYINT GENERATED ALWAYS AS (IF(cancelled_at IS NULL,1,NULL)) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_calendar_events_uid (uid),
  UNIQUE KEY uq_attendance_calendar_event_active (event_date,event_type,active_key),
  KEY idx_attendance_calendar_event_date (event_date,event_type,cancelled_at),
  CONSTRAINT chk_attendance_calendar_event_type CHECK (event_type IN ('NATIONAL_HOLIDAY','COLLECTIVE_LEAVE')),
  CONSTRAINT fk_attendance_calendar_event_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_calendar_site_rules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  rule_type VARCHAR(30) NOT NULL,
  calendar_event_id BIGINT UNSIGNED NULL,
  name VARCHAR(150) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  active_key TINYINT GENERATED ALWAYS AS (IF(cancelled_at IS NULL,1,NULL)) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_calendar_site_rules_uid (uid),
  UNIQUE KEY uq_attendance_calendar_site_rule_active (site_id,business_date,rule_type,active_key),
  KEY idx_attendance_calendar_site_date (site_id,business_date,cancelled_at),
  KEY idx_attendance_calendar_site_event (calendar_event_id),
  CONSTRAINT chk_attendance_calendar_site_rule_type CHECK (rule_type IN ('COLLECTIVE_LEAVE','SITE_HOLIDAY','WORKDAY_OVERRIDE')),
  CONSTRAINT fk_attendance_calendar_site_rule_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_calendar_site_rule_event FOREIGN KEY (calendar_event_id) REFERENCES attendance_calendar_events(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_calendar_site_rule_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_daily_finalization_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  trigger_type VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'RUNNING',
  grace_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 60,
  reason VARCHAR(500) NOT NULL,
  summary JSON NULL,
  warnings JSON NULL,
  error_message VARCHAR(500) NULL,
  requested_by BIGINT UNSIGNED NULL,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_daily_finalization_runs_uid (uid),
  KEY idx_attendance_finalization_site_date (site_id,business_date,id),
  KEY idx_attendance_finalization_status (status,started_at),
  CONSTRAINT chk_attendance_finalization_trigger CHECK (trigger_type IN ('MANUAL','CRON')),
  CONSTRAINT chk_attendance_finalization_status CHECK (status IN ('RUNNING','SUCCEEDED','FAILED','SKIPPED')),
  CONSTRAINT chk_attendance_finalization_grace CHECK (grace_minutes=60),
  CONSTRAINT fk_attendance_finalization_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_finalization_requested_by FOREIGN KEY (requested_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE shifts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  crosses_midnight TINYINT(1) NOT NULL DEFAULT 0,
  late_tolerance_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  early_leave_tolerance_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shifts_uid (uid),
  UNIQUE KEY uq_shifts_site_code (site_id, code),
  KEY idx_shifts_site_active (site_id, is_active),
  CONSTRAINT chk_shifts_midnight CHECK (crosses_midnight IN (0, 1)),
  CONSTRAINT chk_shifts_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_shifts_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_shift_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  shift_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  work_days_json JSON NULL COMMENT 'Array nomor hari ISO 1=Senin sampai 7=Minggu.',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_shift_assignments_uid (uid),
  KEY idx_employee_shift_dates (employee_id, effective_from, effective_to),
  KEY idx_employee_shift_shift (shift_id),
  CONSTRAINT chk_employee_shift_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT fk_employee_shift_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_shift_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE scan_devices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  device_type VARCHAR(30) NOT NULL,
  device_token_hash VARCHAR(255) NULL,
  production_token_hash VARCHAR(255) NULL,
  activation_code_hash VARCHAR(255) NULL,
  activation_code_expires_at DATETIME(3) NULL,
  activated_at DATETIME(3) NULL,
  activated_by BIGINT UNSIGNED NULL,
  production_activated_at DATETIME(3) NULL,
  production_activated_by BIGINT UNSIGNED NULL,
  location_description VARCHAR(255) NULL,
  last_seen_at DATETIME(3) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scan_devices_uid (uid),
  UNIQUE KEY uq_scan_devices_site_code (site_id, code),
  UNIQUE KEY uq_scan_devices_token_hash (device_token_hash),
  UNIQUE KEY uq_scan_devices_production_token_hash (production_token_hash),
  UNIQUE KEY uq_scan_devices_activation_hash (activation_code_hash),
  KEY idx_scan_devices_activated_by (activated_by),
  KEY idx_scan_devices_production_activated_by (production_activated_by),
  CONSTRAINT chk_scan_devices_type CHECK (device_type IN ('MOBILE_CAMERA', 'USB_SCANNER', 'TERMINAL', 'OTHER')),
  CONSTRAINT chk_scan_devices_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_scan_devices_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_scan_devices_activated_by FOREIGN KEY (activated_by) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_scan_devices_production_activated_by FOREIGN KEY (production_activated_by) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  shift_id BIGINT UNSIGNED NULL,
  business_date DATE NOT NULL,
  attendance_status VARCHAR(20) NOT NULL DEFAULT 'PRESENT',
  calendar_day_type VARCHAR(20) NULL,
  calendar_reason_type VARCHAR(30) NULL,
  calendar_event_id BIGINT UNSIGNED NULL,
  calendar_site_rule_id BIGINT UNSIGNED NULL,
  clock_in_at DATETIME(3) NULL,
  clock_out_at DATETIME(3) NULL,
  clock_in_device_id BIGINT UNSIGNED NULL,
  clock_out_device_id BIGINT UNSIGNED NULL,
  clock_in_source VARCHAR(20) NULL,
  clock_out_source VARCHAR(20) NULL,
  clock_in_photo_file_id BIGINT UNSIGNED NULL,
  clock_out_photo_file_id BIGINT UNSIGNED NULL,
  late_minutes INT UNSIGNED NOT NULL DEFAULT 0,
  early_leave_minutes INT UNSIGNED NOT NULL DEFAULT 0,
  worked_minutes INT UNSIGNED NULL,
  is_corrected TINYINT(1) NOT NULL DEFAULT 0,
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_records_uid (uid),
  UNIQUE KEY uq_attendance_employee_date (employee_id, business_date),
  KEY idx_attendance_site_date (site_id, business_date),
  KEY idx_attendance_date_status (business_date, attendance_status),
  KEY idx_attendance_clock_in_device (clock_in_device_id),
  KEY idx_attendance_clock_out_device (clock_out_device_id),
  CONSTRAINT chk_attendance_status CHECK (attendance_status IN ('PRESENT', 'ABSENT', 'LEAVE', 'SICK', 'PERMISSION', 'HOLIDAY')),
  CONSTRAINT chk_attendance_calendar_day_type CHECK (calendar_day_type IN ('WORKDAY','HOLIDAY','NON_WORKDAY')),
  CONSTRAINT chk_attendance_calendar_reason_type CHECK (calendar_reason_type IN ('SHIFT_WEEKDAY','WEEKLY_OFF','NATIONAL_HOLIDAY','COLLECTIVE_LEAVE','SITE_HOLIDAY','WORKDAY_OVERRIDE')),
  CONSTRAINT chk_attendance_clock_order CHECK (clock_out_at IS NULL OR clock_in_at IS NULL OR clock_out_at >= clock_in_at),
  CONSTRAINT chk_attendance_corrected CHECK (is_corrected IN (0, 1)),
  CONSTRAINT fk_attendance_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_calendar_event FOREIGN KEY (calendar_event_id) REFERENCES attendance_calendar_events(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_calendar_site_rule FOREIGN KEY (calendar_site_rule_id) REFERENCES attendance_calendar_site_rules(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_clock_in_device FOREIGN KEY (clock_in_device_id) REFERENCES scan_devices (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_clock_out_device FOREIGN KEY (clock_out_device_id) REFERENCES scan_devices (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_clock_in_photo FOREIGN KEY (clock_in_photo_file_id) REFERENCES files (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_clock_out_photo FOREIGN KEY (clock_out_photo_file_id) REFERENCES files (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_scan_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  attendance_record_id BIGINT UNSIGNED NULL,
  employee_id BIGINT UNSIGNED NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  device_id BIGINT UNSIGNED NULL,
  barcode_value VARCHAR(100) NOT NULL,
  event_type VARCHAR(20) NOT NULL,
  scanned_at DATETIME(3) NOT NULL,
  result_status VARCHAR(20) NOT NULL,
  result_message VARCHAR(255) NULL,
  idempotency_key VARCHAR(100) NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_scan_events_uid (uid),
  UNIQUE KEY uq_attendance_scan_idempotency (idempotency_key),
  KEY idx_attendance_scan_site_time (site_id, scanned_at),
  KEY idx_attendance_scan_employee_time (employee_id, scanned_at),
  KEY idx_attendance_scan_barcode_time (barcode_value, scanned_at),
  CONSTRAINT chk_attendance_scan_event_type CHECK (event_type IN ('CLOCK_IN', 'CLOCK_OUT')),
  CONSTRAINT chk_attendance_scan_result CHECK (result_status IN ('SUCCESS', 'REJECTED', 'ERROR')),
  CONSTRAINT fk_attendance_scan_record FOREIGN KEY (attendance_record_id) REFERENCES attendance_records (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_scan_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_scan_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_scan_device FOREIGN KEY (device_id) REFERENCES scan_devices (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_corrections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  attendance_record_id BIGINT UNSIGNED NOT NULL,
  correction_type VARCHAR(30) NOT NULL,
  old_clock_in_at DATETIME(3) NULL,
  new_clock_in_at DATETIME(3) NULL,
  old_clock_out_at DATETIME(3) NULL,
  new_clock_out_at DATETIME(3) NULL,
  old_status VARCHAR(20) NULL,
  new_status VARCHAR(20) NULL,
  reason VARCHAR(500) NOT NULL,
  approval_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME(3) NULL,
  review_notes VARCHAR(500) NULL,
  applied_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_corrections_uid (uid),
  KEY idx_attendance_corrections_record (attendance_record_id),
  KEY idx_attendance_corrections_approval (approval_status, requested_at),
  CONSTRAINT chk_attendance_correction_type CHECK (correction_type IN ('CLOCK_IN', 'CLOCK_OUT', 'BOTH', 'STATUS')),
  CONSTRAINT chk_attendance_correction_approval CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  CONSTRAINT fk_attendance_correction_record FOREIGN KEY (attendance_record_id) REFERENCES attendance_records (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_classification_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  classification_type VARCHAR(20) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason VARCHAR(500) NOT NULL,
  attachment_file_id BIGINT UNSIGNED NULL,
  approval_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  requested_by BIGINT UNSIGNED NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME(3) NULL,
  review_notes VARCHAR(500) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancelled_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_classification_requests_uid (uid),
  UNIQUE KEY uq_attendance_classification_attachment (attachment_file_id),
  KEY idx_attendance_classification_employee_dates (employee_id, start_date, end_date),
  KEY idx_attendance_classification_site_status (site_id, approval_status, requested_at),
  CONSTRAINT chk_attendance_classification_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_attendance_classification_type CHECK (classification_type IN ('LEAVE', 'SICK', 'PERMISSION')),
  CONSTRAINT chk_attendance_classification_approval CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  CONSTRAINT fk_attendance_classification_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_classification_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_classification_attachment FOREIGN KEY (attachment_file_id) REFERENCES files(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_classification_requested_by FOREIGN KEY (requested_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_classification_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_classification_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_classification_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  request_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  shift_assignment_id BIGINT UNSIGNED NULL,
  attendance_record_id BIGINT UNSIGNED NULL,
  outcome VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_classification_details_uid (uid),
  UNIQUE KEY uq_attendance_classification_request_date (request_id, business_date),
  KEY idx_attendance_classification_detail_employee_date (employee_id, business_date, outcome),
  KEY idx_attendance_classification_detail_attendance (attendance_record_id),
  CONSTRAINT chk_attendance_classification_outcome CHECK (outcome IN ('PENDING', 'APPLIED', 'REVERSED', 'SKIPPED_NON_WORKDAY', 'SKIPPED_HOLIDAY')),
  CONSTRAINT fk_attendance_classification_detail_request FOREIGN KEY (request_id) REFERENCES attendance_classification_requests(id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_attendance_classification_detail_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_classification_detail_shift_assignment FOREIGN KEY (shift_assignment_id) REFERENCES employee_shift_assignments(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_attendance_classification_detail_attendance FOREIGN KEY (attendance_record_id) REFERENCES attendance_records(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- E. PRODUKSI BORONGAN DAN TARIF PER SITE
-- ============================================================================

CREATE TABLE work_units (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(100) NOT NULL,
  decimal_precision TINYINT UNSIGNED NOT NULL DEFAULT 2,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_work_units_uid (uid),
  UNIQUE KEY uq_work_units_code (code),
  CONSTRAINT chk_work_units_precision CHECK (decimal_precision <= 4),
  CONSTRAINT chk_work_units_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  description VARCHAR(500) NULL,
  default_unit_id BIGINT UNSIGNED NOT NULL,
  position_id BIGINT UNSIGNED NULL,
  category VARCHAR(50) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_jobs_uid (uid),
  UNIQUE KEY uq_production_jobs_code (code),
  KEY idx_production_jobs_position_active (position_id, is_active),
  KEY idx_production_jobs_active (is_active),
  CONSTRAINT chk_production_jobs_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_production_jobs_unit FOREIGN KEY (default_unit_id) REFERENCES work_units (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_jobs_position FOREIGN KEY (position_id) REFERENCES positions (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_job_rates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  production_job_id BIGINT UNSIGNED NOT NULL,
  unit_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  rate_amount DECIMAL(18,4) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'IDR',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  reference_number VARCHAR(100) NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_job_rates_uid (uid),
  UNIQUE KEY uq_production_job_rates_start (site_id, production_job_id, effective_from),
  KEY idx_production_job_rates_lookup (site_id, production_job_id, effective_from, effective_to, status),
  CONSTRAINT chk_production_job_rates_amount CHECK (rate_amount >= 0),
  CONSTRAINT chk_production_job_rates_status CHECK (status IN ('DRAFT', 'ACTIVE', 'INACTIVE')),
  CONSTRAINT chk_production_job_rates_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT fk_production_job_rates_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_job_rates_job FOREIGN KEY (production_job_id) REFERENCES production_jobs (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_job_rates_unit FOREIGN KEY (unit_id) REFERENCES work_units (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_job_rate_tiers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  job_rate_id BIGINT UNSIGNED NOT NULL,
  min_quantity DECIMAL(18,4) NOT NULL,
  rate_amount DECIMAL(18,4) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_job_rate_tiers_uid (uid),
  UNIQUE KEY uq_production_job_rate_tiers_start (job_rate_id,min_quantity),
  CONSTRAINT chk_production_job_rate_tiers_min CHECK (min_quantity >= 1),
  CONSTRAINT chk_production_job_rate_tiers_amount CHECK (rate_amount >= 0),
  CONSTRAINT fk_production_job_rate_tiers_rate FOREIGN KEY (job_rate_id) REFERENCES production_job_rates(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_quantity_deduction_policies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  production_section_id BIGINT UNSIGNED NULL COMMENT 'Legacy metadata; not a policy scope',
  production_job_id BIGINT UNSIGNED NOT NULL,
  percentage DECIMAL(7,4) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_quantity_deduction_uid (uid),
  UNIQUE KEY uq_production_quantity_deduction_start (site_id,production_job_id,effective_from),
  KEY idx_production_quantity_deduction_lookup (site_id,production_job_id,status,effective_from,effective_to),
  KEY idx_production_quantity_deduction_legacy_section (production_section_id),
  CONSTRAINT chk_production_quantity_deduction_percentage CHECK (percentage >= 0 AND percentage < 100),
  CONSTRAINT chk_production_quantity_deduction_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_production_quantity_deduction_status CHECK (status IN ('ACTIVE','INACTIVE')),
  CONSTRAINT fk_production_quantity_deduction_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_quantity_deduction_section FOREIGN KEY (production_section_id) REFERENCES production_sections(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_quantity_deduction_job FOREIGN KEY (production_job_id) REFERENCES production_jobs(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_job_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  production_job_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_job_assignments_uid (uid),
  UNIQUE KEY uq_employee_job_assignment_start (employee_id, production_job_id, site_id, effective_from),
  KEY idx_employee_job_assignment_dates (employee_id, effective_from, effective_to),
  CONSTRAINT chk_employee_job_assignment_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_employee_job_assignment_primary CHECK (is_primary IN (0, 1)),
  CONSTRAINT chk_employee_job_assignment_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT fk_employee_job_assignment_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_job_assignment_job FOREIGN KEY (production_job_id) REFERENCES production_jobs (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_job_assignment_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  transaction_number VARCHAR(60) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  work_group_id BIGINT UNSIGNED NULL,
  production_section_id BIGINT UNSIGNED NULL,
  production_module_id BIGINT UNSIGNED NULL,
  production_job_id BIGINT UNSIGNED NOT NULL,
  unit_id BIGINT UNSIGNED NOT NULL,
  job_rate_id BIGINT UNSIGNED NOT NULL,
  attendance_record_id BIGINT UNSIGNED NOT NULL,
  scan_device_id BIGINT UNSIGNED NULL,
  business_date DATE NOT NULL,
  transaction_at DATETIME(3) NOT NULL,
  quantity DECIMAL(18,4) NOT NULL,
  quantity_deduction_policy_id BIGINT UNSIGNED NULL,
  quantity_deduction_percentage DECIMAL(7,4) NOT NULL DEFAULT 0,
  deducted_quantity DECIMAL(18,4) NOT NULL DEFAULT 0,
  payable_quantity DECIMAL(18,4) NOT NULL,
  rate_snapshot DECIMAL(18,4) NOT NULL,
  gross_amount DECIMAL(18,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED',
  entry_source VARCHAR(20) NOT NULL DEFAULT 'TERMINAL',
  idempotency_key VARCHAR(100) NULL,
  notes VARCHAR(500) NULL,
  voided_at DATETIME(3) NULL,
  voided_by BIGINT UNSIGNED NULL,
  void_reason VARCHAR(500) NULL,
  payroll_locked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_transactions_uid (uid),
  UNIQUE KEY uq_production_transactions_number (transaction_number),
  UNIQUE KEY uq_production_transactions_idempotency (idempotency_key),
  KEY idx_production_employee_date (employee_id, business_date),
  KEY idx_production_site_date (site_id, business_date),
  KEY idx_production_module_date (production_module_id,business_date),
  KEY idx_production_job_date (production_job_id, business_date),
  KEY idx_production_group_date (work_group_id, business_date),
  KEY idx_production_transaction_section_date (production_section_id,business_date),
  KEY idx_production_transaction_deduction_policy (quantity_deduction_policy_id),
  KEY idx_production_status_date (status, business_date),
  CONSTRAINT chk_production_quantity CHECK (quantity > 0),
  CONSTRAINT chk_production_transaction_deduction_percentage CHECK (quantity_deduction_percentage >= 0 AND quantity_deduction_percentage < 100),
  CONSTRAINT chk_production_transaction_deducted_quantity CHECK (deducted_quantity >= 0 AND deducted_quantity <= quantity),
  CONSTRAINT chk_production_transaction_payable_quantity CHECK (payable_quantity >= 0 AND payable_quantity = quantity - deducted_quantity),
  CONSTRAINT chk_production_rate CHECK (rate_snapshot >= 0),
  CONSTRAINT chk_production_gross CHECK (gross_amount >= 0),
  CONSTRAINT chk_production_status CHECK (status IN ('POSTED', 'VOID')),
  CONSTRAINT chk_production_entry_source CHECK (entry_source IN ('TERMINAL', 'HISTORICAL', 'CORRECTION')),
  CONSTRAINT fk_production_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_transaction_module FOREIGN KEY (production_module_id) REFERENCES production_modules(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_production_group FOREIGN KEY (work_group_id) REFERENCES work_groups (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_production_transaction_section FOREIGN KEY (production_section_id) REFERENCES production_sections(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_transaction_deduction_policy FOREIGN KEY (quantity_deduction_policy_id) REFERENCES production_quantity_deduction_policies(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_job FOREIGN KEY (production_job_id) REFERENCES production_jobs (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_unit FOREIGN KEY (unit_id) REFERENCES work_units (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_rate FOREIGN KEY (job_rate_id) REFERENCES production_job_rates (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_attendance FOREIGN KEY (attendance_record_id) REFERENCES attendance_records (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_device FOREIGN KEY (scan_device_id) REFERENCES scan_devices (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Owner-run additive migration before deploying Linting/Batil pairing.
-- No seeds, backfill, or changes to historical transactions. Do not auto-run.
-- RESTRICT preserves immutable transaction IDs and avoids CHECK/CASCADE error 1901.
CREATE TABLE production_transaction_pairs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  linting_transaction_id BIGINT UNSIGNED NOT NULL,
  batil_transaction_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_pair_uid (uid),
  UNIQUE KEY uq_production_pair_linting (linting_transaction_id),
  UNIQUE KEY uq_production_pair_batil (batil_transaction_id),
  CONSTRAINT chk_production_pair_distinct CHECK (linting_transaction_id <> batil_transaction_id),
  CONSTRAINT fk_production_pair_linting FOREIGN KEY (linting_transaction_id) REFERENCES production_transactions(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_production_pair_batil FOREIGN KEY (batil_transaction_id) REFERENCES production_transactions(id) ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- Owner-run additive migration. No seeds, backfill, quantity or Payroll changes.
-- Run once before deploying QC master APIs. MySQL DDL is not transactional.

CREATE TABLE production_brands (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  production_category VARCHAR(20) NULL DEFAULT 'REGULER',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_brand_uid (uid),
  UNIQUE KEY uq_production_brand_code (code),
  UNIQUE KEY uq_production_brand_site_name (site_id,name),
  KEY idx_production_brand_options (site_id,is_active,sort_order),
  CONSTRAINT chk_production_brand_category CHECK (production_category IS NULL OR production_category IN ('REGULER','PREMIUM')),
  CONSTRAINT chk_production_brand_active CHECK (is_active IN (0,1)),
  CONSTRAINT fk_production_brand_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_brand_category_histories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  brand_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(20) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_prod_brand_category_uid (uid),
  UNIQUE KEY uq_prod_brand_category_start (brand_id,effective_from),
  KEY idx_prod_brand_category_dates (brand_id,effective_from,effective_to),
  CONSTRAINT chk_prod_brand_category CHECK (category IN ('REGULER','PREMIUM')),
  CONSTRAINT chk_prod_brand_category_dates CHECK (effective_to IS NULL OR effective_to>=effective_from),
  CONSTRAINT fk_prod_brand_category_master FOREIGN KEY (brand_id) REFERENCES production_brands(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_defects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(150) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_defect_uid (uid),
  UNIQUE KEY uq_production_defect_code (code),
  UNIQUE KEY uq_production_defect_name (name),
  KEY idx_production_defect_options (is_active,sort_order),
  CONSTRAINT chk_production_defect_active CHECK (is_active IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_transaction_qc (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  production_transaction_id BIGINT UNSIGNED NOT NULL,
  brand_id BIGINT UNSIGNED NULL,
  brand_code_snapshot VARCHAR(40) NULL,
  brand_name_snapshot VARCHAR(150) NULL,
  weight_1_grams DECIMAL(10,2) NULL,
  weight_2_grams DECIMAL(10,2) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_qc_uid (uid),
  UNIQUE KEY uq_production_qc_transaction (production_transaction_id),
  KEY idx_production_qc_brand (brand_id),
  CONSTRAINT chk_production_qc_weight_1 CHECK (weight_1_grams IS NULL OR weight_1_grams>0),
  CONSTRAINT chk_production_qc_weight_2 CHECK (weight_2_grams IS NULL OR weight_2_grams>0),
  CONSTRAINT fk_production_qc_transaction FOREIGN KEY (production_transaction_id) REFERENCES production_transactions(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_qc_brand FOREIGN KEY (brand_id) REFERENCES production_brands(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_transaction_qc_defects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  production_transaction_qc_id BIGINT UNSIGNED NOT NULL,
  defect_id BIGINT UNSIGNED NOT NULL,
  defect_code_snapshot VARCHAR(40) NOT NULL,
  defect_name_snapshot VARCHAR(150) NOT NULL,
  sort_order_snapshot INT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_qc_defect_uid (uid),
  UNIQUE KEY uq_production_qc_defect_item (production_transaction_qc_id,defect_id),
  KEY idx_production_qc_defect_master (defect_id),
  CONSTRAINT chk_production_qc_defect_quantity CHECK (quantity>=0),
  CONSTRAINT fk_production_qc_defect_header FOREIGN KEY (production_transaction_qc_id) REFERENCES production_transaction_qc(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_qc_defect_master FOREIGN KEY (defect_id) REFERENCES production_defects(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_transaction_rate_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  production_transaction_id BIGINT UNSIGNED NOT NULL,
  job_rate_tier_id BIGINT UNSIGNED NULL,
  min_quantity_snapshot DECIMAL(18,4) NOT NULL,
  quantity DECIMAL(18,4) NOT NULL,
  rate_snapshot DECIMAL(18,4) NOT NULL,
  amount DECIMAL(18,2) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_transaction_rate_details_uid (uid),
  UNIQUE KEY uq_production_transaction_rate_details_tier (production_transaction_id,min_quantity_snapshot),
  KEY idx_production_transaction_rate_details_tier (job_rate_tier_id),
  CONSTRAINT chk_production_transaction_rate_details_min CHECK (min_quantity_snapshot >= 1),
  CONSTRAINT chk_production_transaction_rate_details_quantity CHECK (quantity > 0),
  CONSTRAINT chk_production_transaction_rate_details_amount CHECK (rate_snapshot >= 0 AND amount >= 0),
  CONSTRAINT fk_production_transaction_rate_details_transaction FOREIGN KEY (production_transaction_id) REFERENCES production_transactions(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_transaction_rate_details_tier FOREIGN KEY (job_rate_tier_id) REFERENCES production_job_rate_tiers(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_transaction_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  production_transaction_id BIGINT UNSIGNED NOT NULL,
  replacement_transaction_id BIGINT UNSIGNED NULL,
  revision_number INT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NULL,
  before_data JSON NOT NULL,
  after_data JSON NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_revisions_uid (uid),
  UNIQUE KEY uq_production_revisions_number (production_transaction_id, revision_number),
  UNIQUE KEY uq_production_revisions_replacement (replacement_transaction_id),
  UNIQUE KEY uq_production_revisions_idempotency (idempotency_key),
  CONSTRAINT chk_production_revision_type CHECK (revision_type IN ('CORRECTION', 'VOID')),
  CONSTRAINT fk_production_revision_transaction FOREIGN KEY (production_transaction_id) REFERENCES production_transactions (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_production_revision_replacement FOREIGN KEY (replacement_transaction_id) REFERENCES production_transactions (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_job_assignment_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_job_assignment_id BIGINT UNSIGNED NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NOT NULL,
  after_data JSON NOT NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_job_assignment_revisions_uid (uid),
  UNIQUE KEY uq_employee_job_assignment_revisions_idempotency (idempotency_key),
  KEY idx_employee_job_assignment_revisions_assignment (employee_job_assignment_id,revised_at),
  CONSTRAINT fk_employee_job_assignment_revisions_assignment FOREIGN KEY (employee_job_assignment_id) REFERENCES employee_job_assignments(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE production_job_rate_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  production_job_rate_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NOT NULL,
  after_data JSON NOT NULL,
  reason VARCHAR(500) NOT NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_production_job_rate_revisions_uid (uid),
  UNIQUE KEY uq_production_job_rate_revisions_idempotency (idempotency_key),
  KEY idx_production_job_rate_revisions_rate (production_job_rate_id,revised_at),
  CONSTRAINT chk_production_job_rate_revision_type CHECK (revision_type IN ('CORRECTION','CANCELLATION')),
  CONSTRAINT fk_production_job_rate_revisions_rate FOREIGN KEY (production_job_rate_id) REFERENCES production_job_rates(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- F. PAYROLL
-- ============================================================================

CREATE TABLE payroll_component_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  component_category VARCHAR(20) NOT NULL,
  calculation_method VARCHAR(20) NOT NULL DEFAULT 'FIXED',
  is_taxable TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  description VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_component_types_uid (uid),
  UNIQUE KEY uq_payroll_component_types_code (code),
  CONSTRAINT chk_payroll_component_category CHECK (component_category IN ('EARNING', 'DEDUCTION')),
  CONSTRAINT chk_payroll_component_method CHECK (calculation_method IN ('FIXED', 'MANUAL', 'FORMULA')),
  CONSTRAINT chk_payroll_component_taxable CHECK (is_taxable IN (0, 1)),
  CONSTRAINT chk_payroll_component_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employee_payroll_components (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  payroll_component_type_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  formula_json JSON NULL,
  notes VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_employee_payroll_components_uid (uid),
  KEY idx_employee_payroll_components_dates (employee_id, effective_from, effective_to, is_active),
  KEY idx_employee_payroll_components_type (payroll_component_type_id),
  CONSTRAINT chk_employee_payroll_components_amount CHECK (amount >= 0),
  CONSTRAINT chk_employee_payroll_components_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_employee_payroll_components_active CHECK (is_active IN (0, 1)),
  CONSTRAINT fk_employee_payroll_component_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_employee_payroll_component_type FOREIGN KEY (payroll_component_type_id) REFERENCES payroll_component_types (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_periods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  period_code VARCHAR(50) NOT NULL,
  period_name VARCHAR(150) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  payment_date DATE NULL,
  payroll_basis VARCHAR(20) NOT NULL DEFAULT 'PIECE_RATE',
  pay_frequency VARCHAR(20) NOT NULL DEFAULT 'WEEKLY',
  employee_type_code VARCHAR(30) NOT NULL,
  deduct_bpjs TINYINT(1) NOT NULL DEFAULT 0,
  bpjs_contribution_month DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  current_run_id BIGINT UNSIGNED NULL COMMENT 'Logical reference to payroll_runs.id; circular FK intentionally omitted.',
  approved_at DATETIME(3) NULL,
  approved_by BIGINT UNSIGNED NULL,
  closed_at DATETIME(3) NULL,
  closed_by BIGINT UNSIGNED NULL,
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_periods_uid (uid),
  UNIQUE KEY uq_payroll_periods_site_code (site_id, period_code),
  KEY idx_payroll_periods_site_dates (site_id, period_start, period_end),
  KEY idx_payroll_periods_scheme_dates (site_id,payroll_basis,pay_frequency,employee_type_code,period_start,period_end),
  KEY idx_payroll_periods_status (status),
  KEY idx_payroll_periods_cancelled_by (cancelled_by),
  CONSTRAINT chk_payroll_period_dates CHECK (period_end >= period_start),
  CONSTRAINT chk_payroll_period_basis CHECK (payroll_basis IN ('PIECE_RATE', 'TIME_BASED')),
  CONSTRAINT chk_payroll_period_frequency CHECK (pay_frequency IN ('WEEKLY', 'MONTHLY')),
  CONSTRAINT chk_payroll_period_scheme CHECK (
    (employee_type_code='BORONGAN' AND payroll_basis='PIECE_RATE' AND pay_frequency='WEEKLY')
    OR (employee_type_code IN ('HARIAN','TRAINING') AND payroll_basis='TIME_BASED' AND pay_frequency='WEEKLY')
    OR (employee_type_code='BULANAN' AND payroll_basis='TIME_BASED' AND pay_frequency='MONTHLY')
  ),
  CONSTRAINT chk_payroll_period_bpjs CHECK ((deduct_bpjs=0 AND bpjs_contribution_month IS NULL) OR (deduct_bpjs=1 AND employee_type_code='BORONGAN' AND DAY(bpjs_contribution_month)=1)),
  CONSTRAINT chk_payroll_period_status CHECK (status IN ('DRAFT', 'CALCULATED', 'APPROVED', 'CLOSED', 'CANCELLED')),
  CONSTRAINT chk_payroll_period_cancellation CHECK ((status='CANCELLED' AND cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(cancellation_reason))>=5) OR (status<>'CANCELLED' AND cancelled_at IS NULL AND cancellation_reason IS NULL)),
  CONSTRAINT fk_payroll_period_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_period_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_period_policy_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  payroll_policy_version_id BIGINT UNSIGNED NOT NULL,
  policy_snapshot JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_period_policy_snapshot_uid (uid),
  UNIQUE KEY uq_payroll_period_policy_snapshot_period (payroll_period_id),
  CONSTRAINT fk_payroll_period_policy_snapshot_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_period_policy_snapshot_policy FOREIGN KEY (payroll_policy_version_id) REFERENCES payroll_policy_versions(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_period_manual_components (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  payroll_component_type_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(18,2) NOT NULL,
  notes VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  active_slot TINYINT UNSIGNED NULL DEFAULT 1,
  idempotency_key VARCHAR(100) NOT NULL,
  cancelled_at DATETIME(3) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancellation_reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_manual_components_uid (uid),
  UNIQUE KEY uq_payroll_manual_components_idempotency (idempotency_key),
  UNIQUE KEY uq_payroll_manual_components_active (payroll_period_id,employee_id,payroll_component_type_id,active_slot),
  KEY idx_payroll_manual_components_period_status (payroll_period_id,status),
  KEY idx_payroll_manual_components_employee (employee_id),
  KEY idx_payroll_manual_components_type (payroll_component_type_id),
  CONSTRAINT chk_payroll_manual_component_amount CHECK (amount>=0),
  CONSTRAINT chk_payroll_manual_component_status CHECK (status IN ('ACTIVE','CANCELLED')),
  CONSTRAINT chk_payroll_manual_component_slot CHECK ((status='ACTIVE' AND active_slot=1) OR (status='CANCELLED' AND active_slot IS NULL)),
  CONSTRAINT chk_payroll_manual_component_cancel CHECK ((status='ACTIVE' AND cancelled_at IS NULL AND cancellation_reason IS NULL) OR (status='CANCELLED' AND active_slot IS NULL AND cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(cancellation_reason))>=5)),
  CONSTRAINT fk_payroll_manual_component_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_manual_component_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_manual_component_type FOREIGN KEY (payroll_component_type_id) REFERENCES payroll_component_types(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_manual_component_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_period_manual_component_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_manual_component_id BIGINT UNSIGNED NOT NULL,
  revision_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  before_data JSON NOT NULL,
  after_data JSON NULL,
  reason VARCHAR(500) NULL,
  revised_by BIGINT UNSIGNED NOT NULL,
  revised_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_manual_component_revisions_uid (uid),
  UNIQUE KEY uq_payroll_manual_component_revisions_idempotency (idempotency_key),
  KEY idx_payroll_manual_component_revisions_source (payroll_period_manual_component_id,revised_at),
  CONSTRAINT chk_payroll_manual_component_revision_type CHECK (revision_type IN ('CREATE','CORRECTION','CANCELLATION')),
  CONSTRAINT fk_payroll_manual_component_revision_source FOREIGN KEY (payroll_period_manual_component_id) REFERENCES payroll_period_manual_components(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  run_number INT UNSIGNED NOT NULL,
  run_type VARCHAR(20) NOT NULL DEFAULT 'SIMULATION',
  status VARCHAR(20) NOT NULL DEFAULT 'PROCESSING',
  processing_slot TINYINT UNSIGNED NULL COMMENT 'Bernilai 1 hanya saat PROCESSING untuk mencegah run paralel per periode.',
  calculation_version VARCHAR(30) NOT NULL DEFAULT '1.0',
  calculation_started_at DATETIME(3) NOT NULL,
  calculation_finished_at DATETIME(3) NULL,
  employee_count INT UNSIGNED NOT NULL DEFAULT 0,
  total_piece_rate_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_basic_salary_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_earnings DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_deductions DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_net_pay DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  error_message TEXT NULL,
  parameters_json JSON NULL,
  calculated_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_runs_uid (uid),
  UNIQUE KEY uq_payroll_runs_idempotency (idempotency_key),
  UNIQUE KEY uq_payroll_runs_number (payroll_period_id, run_number),
  UNIQUE KEY uq_payroll_runs_period_id (payroll_period_id, id),
  UNIQUE KEY uq_payroll_runs_processing_period (payroll_period_id, processing_slot),
  KEY idx_payroll_runs_status (status),
  CONSTRAINT chk_payroll_runs_type CHECK (run_type IN ('SIMULATION', 'FINAL')),
  CONSTRAINT chk_payroll_runs_status CHECK (status IN ('PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  CONSTRAINT chk_payroll_runs_processing_slot CHECK ((status='PROCESSING' AND processing_slot=1) OR (status<>'PROCESSING' AND processing_slot IS NULL)),
  CONSTRAINT chk_payroll_runs_totals CHECK (total_piece_rate_amount >= 0 AND total_basic_salary_amount >= 0 AND total_earnings >= 0 AND total_deductions >= 0),
  CONSTRAINT fk_payroll_runs_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE payroll_periods
  ADD CONSTRAINT fk_payroll_period_current_run FOREIGN KEY (current_run_id) REFERENCES payroll_runs (id) ON UPDATE CASCADE ON DELETE SET NULL;

CREATE TABLE payroll_employee_results (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_run_id BIGINT UNSIGNED NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  employee_number_snapshot VARCHAR(50) NOT NULL,
  employee_name_snapshot VARCHAR(150) NOT NULL,
  employee_type_snapshot VARCHAR(30) NOT NULL,
  department_name_snapshot VARCHAR(100) NULL,
  position_name_snapshot VARCHAR(100) NULL,
  work_group_name_snapshot VARCHAR(100) NULL,
  attendance_days INT UNSIGNED NOT NULL DEFAULT 0,
  production_transaction_count INT UNSIGNED NOT NULL DEFAULT 0,
  piece_rate_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  basic_salary_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  additional_earnings DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  gross_earnings DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_deductions DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  net_pay DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  bank_name_snapshot VARCHAR(100) NULL,
  bank_account_number_snapshot VARCHAR(50) NULL,
  bank_account_name_snapshot VARCHAR(150) NULL,
  calculation_notes VARCHAR(500) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'CALCULATED',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_employee_results_uid (uid),
  UNIQUE KEY uq_payroll_employee_result (payroll_run_id, employee_id),
  KEY idx_payroll_employee_period (payroll_period_id, employee_id),
  KEY idx_payroll_employee_site (site_id),
  CONSTRAINT chk_payroll_employee_amounts CHECK (piece_rate_amount >= 0 AND basic_salary_amount >= 0 AND additional_earnings >= 0 AND gross_earnings >= 0 AND total_deductions >= 0),
  CONSTRAINT chk_payroll_employee_status CHECK (status IN ('CALCULATED', 'REVIEWED', 'EXCLUDED')),
  CONSTRAINT fk_payroll_employee_run FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_bpjs_monthly_settlements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  contribution_month DATE NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_bpjs_settlements_uid (uid),
  UNIQUE KEY uq_payroll_bpjs_settlements_employee_month (employee_id,contribution_month),
  KEY idx_payroll_bpjs_settlements_period (payroll_period_id),
  KEY idx_payroll_bpjs_settlements_site_month (site_id,contribution_month),
  CONSTRAINT chk_payroll_bpjs_settlement_month CHECK (DAY(contribution_month)=1),
  CONSTRAINT fk_payroll_bpjs_settlement_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_bpjs_settlement_site FOREIGN KEY (site_id) REFERENCES sites(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_bpjs_settlement_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_bpjs_settlement_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_employee_bpjs_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  payroll_bpjs_settlement_id BIGINT UNSIGNED NOT NULL,
  payroll_bpjs_policy_id BIGINT UNSIGNED NOT NULL,
  site_bpjs_setting_id BIGINT UNSIGNED NULL,
  site_minimum_wage_id BIGINT UNSIGNED NOT NULL,
  employee_bpjs_enrollment_id BIGINT UNSIGNED NULL,
  contribution_month DATE NOT NULL,
  minimum_wage_snapshot DECIMAL(18,2) NOT NULL,
  rounding_unit_snapshot INT UNSIGNED NOT NULL,
  health_employer_rate_snapshot DECIMAL(7,4) NOT NULL,
  health_employer_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  health_employee_rate_snapshot DECIMAL(7,4) NOT NULL,
  health_employee_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  jht_employer_rate_snapshot DECIMAL(7,4) NOT NULL,
  jht_employer_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  jht_employee_rate_snapshot DECIMAL(7,4) NOT NULL,
  jht_employee_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  jkk_employer_rate_snapshot DECIMAL(7,4) NOT NULL,
  jkk_employer_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  jkm_employer_rate_snapshot DECIMAL(7,4) NOT NULL,
  jkm_employer_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  jp_employer_rate_snapshot DECIMAL(7,4) NOT NULL,
  jp_employer_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  jp_employee_rate_snapshot DECIMAL(7,4) NOT NULL,
  jp_employee_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_employee_deduction DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  total_employer_contribution DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  policy_snapshot JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_employee_bpjs_details_uid (uid),
  UNIQUE KEY uq_payroll_employee_bpjs_details_result (payroll_employee_result_id),
  KEY idx_payroll_employee_bpjs_settlement (payroll_bpjs_settlement_id),
  KEY idx_payroll_employee_bpjs_policy (payroll_bpjs_policy_id),
  KEY idx_payroll_employee_bpjs_month (contribution_month),
  CONSTRAINT chk_payroll_employee_bpjs_amounts CHECK (minimum_wage_snapshot>0 AND rounding_unit_snapshot>0 AND health_employer_amount>=0 AND health_employee_amount>=0 AND jht_employer_amount>=0 AND jht_employee_amount>=0 AND jkk_employer_amount>=0 AND jkm_employer_amount>=0 AND jp_employer_amount>=0 AND jp_employee_amount>=0 AND total_employee_deduction>=0 AND total_employer_contribution>=0),
  CONSTRAINT fk_payroll_employee_bpjs_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_bpjs_settlement FOREIGN KEY (payroll_bpjs_settlement_id) REFERENCES payroll_bpjs_monthly_settlements(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_bpjs_policy FOREIGN KEY (payroll_bpjs_policy_id) REFERENCES payroll_bpjs_policies(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_bpjs_site_setting FOREIGN KEY (site_bpjs_setting_id) REFERENCES site_bpjs_settings(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_bpjs_umk FOREIGN KEY (site_minimum_wage_id) REFERENCES site_minimum_wages(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_bpjs_enrollment FOREIGN KEY (employee_bpjs_enrollment_id) REFERENCES employee_bpjs_enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_employee_bpjs_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_payroll_employee_bpjs_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_production_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  production_transaction_id BIGINT UNSIGNED NOT NULL,
  production_job_id BIGINT UNSIGNED NOT NULL,
  production_section_id_snapshot BIGINT UNSIGNED NULL,
  business_date DATE NOT NULL,
  transaction_number_snapshot VARCHAR(60) NOT NULL,
  job_name_snapshot VARCHAR(150) NOT NULL,
  unit_name_snapshot VARCHAR(100) NOT NULL,
  quantity_snapshot DECIMAL(18,4) NOT NULL,
  quantity_deduction_policy_id_snapshot BIGINT UNSIGNED NULL,
  quantity_deduction_percentage_snapshot DECIMAL(7,4) NOT NULL DEFAULT 0,
  deducted_quantity_snapshot DECIMAL(18,4) NOT NULL DEFAULT 0,
  payable_quantity_snapshot DECIMAL(18,4) NOT NULL,
  rate_snapshot DECIMAL(18,4) NOT NULL,
  amount_snapshot DECIMAL(18,2) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_production_details_uid (uid),
  UNIQUE KEY uq_payroll_production_transaction (payroll_employee_result_id, production_transaction_id),
  KEY idx_payroll_production_job (production_job_id),
  KEY idx_payroll_production_date (business_date),
  KEY idx_payroll_production_transaction (production_transaction_id),
  CONSTRAINT chk_payroll_production_quantity CHECK (quantity_snapshot > 0),
  CONSTRAINT chk_payroll_production_deduction_percentage CHECK (quantity_deduction_percentage_snapshot >= 0 AND quantity_deduction_percentage_snapshot < 100),
  CONSTRAINT chk_payroll_production_deducted_quantity CHECK (deducted_quantity_snapshot >= 0 AND deducted_quantity_snapshot <= quantity_snapshot),
  CONSTRAINT chk_payroll_production_payable_quantity CHECK (payable_quantity_snapshot >= 0 AND payable_quantity_snapshot = quantity_snapshot - deducted_quantity_snapshot),
  CONSTRAINT chk_payroll_production_amounts CHECK (rate_snapshot >= 0 AND amount_snapshot >= 0),
  CONSTRAINT fk_payroll_production_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_production_transaction FOREIGN KEY (production_transaction_id) REFERENCES production_transactions (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_production_job FOREIGN KEY (production_job_id) REFERENCES production_jobs (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_production_rate_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_production_detail_id BIGINT UNSIGNED NOT NULL,
  min_quantity_snapshot DECIMAL(18,4) NOT NULL,
  quantity_snapshot DECIMAL(18,4) NOT NULL,
  rate_snapshot DECIMAL(18,4) NOT NULL,
  amount_snapshot DECIMAL(18,2) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_production_rate_details_uid (uid),
  UNIQUE KEY uq_payroll_production_rate_details_tier (payroll_production_detail_id,min_quantity_snapshot),
  CONSTRAINT chk_payroll_production_rate_details_values CHECK (min_quantity_snapshot>=1 AND quantity_snapshot>0 AND rate_snapshot>=0 AND amount_snapshot>=0),
  CONSTRAINT fk_payroll_production_rate_details_parent FOREIGN KEY (payroll_production_detail_id) REFERENCES payroll_production_details(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_time_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  attendance_record_id BIGINT UNSIGNED NULL,
  employee_daily_rate_history_id BIGINT UNSIGNED NULL,
  site_assistance_id BIGINT UNSIGNED NULL,
  business_date DATE NOT NULL,
  attendance_status_snapshot VARCHAR(30) NOT NULL,
  calendar_day_type_snapshot VARCHAR(30) NOT NULL,
  is_scheduled TINYINT(1) NOT NULL DEFAULT 0,
  is_payable TINYINT(1) NOT NULL DEFAULT 0,
  daily_rate_snapshot DECIMAL(18,2) NOT NULL,
  amount_snapshot DECIMAL(18,2) NOT NULL,
  worked_minutes_snapshot INT UNSIGNED NULL,
  warning_code VARCHAR(30) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_time_details_uid (uid),
  UNIQUE KEY uq_payroll_time_result_date (payroll_employee_result_id,business_date),
  KEY idx_payroll_time_attendance (attendance_record_id),
  KEY idx_payroll_time_rate (employee_daily_rate_history_id),
  KEY idx_payroll_time_date (business_date),
  CONSTRAINT chk_payroll_time_flags CHECK (is_scheduled IN (0,1) AND is_payable IN (0,1)),
  CONSTRAINT chk_payroll_time_amounts CHECK (daily_rate_snapshot>0 AND amount_snapshot>=0),
  CONSTRAINT chk_payroll_time_payable CHECK ((is_payable=1 AND attendance_status_snapshot='PRESENT' AND amount_snapshot=daily_rate_snapshot) OR (is_payable=0 AND amount_snapshot=0)),
  CONSTRAINT chk_payroll_time_warning CHECK (warning_code IS NULL OR warning_code='OFFDAY_PRESENT'),
  CONSTRAINT fk_payroll_time_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_time_attendance FOREIGN KEY (attendance_record_id) REFERENCES attendance_records(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_time_rate FOREIGN KEY (employee_daily_rate_history_id) REFERENCES employee_daily_rate_histories(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_monthly_summaries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  employee_salary_history_id BIGINT UNSIGNED NOT NULL,
  full_basic_salary_snapshot DECIMAL(18,2) NOT NULL,
  currency_snapshot CHAR(3) NOT NULL,
  period_calendar_days SMALLINT UNSIGNED NOT NULL,
  eligible_calendar_days SMALLINT UNSIGNED NOT NULL,
  prorated_basic_salary DECIMAL(18,2) NOT NULL,
  scheduled_work_days SMALLINT UNSIGNED NOT NULL,
  alpha_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  permission_days SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  alpha_deduction DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  permission_deduction DECIMAL(18,2) NOT NULL DEFAULT 0.00,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_monthly_summaries_uid (uid),
  UNIQUE KEY uq_payroll_monthly_summary_result (payroll_employee_result_id),
  KEY idx_payroll_monthly_summary_salary (employee_salary_history_id),
  CONSTRAINT chk_payroll_monthly_summary_days CHECK (period_calendar_days>0 AND eligible_calendar_days BETWEEN 1 AND period_calendar_days AND scheduled_work_days>=alpha_days+permission_days),
  CONSTRAINT chk_payroll_monthly_summary_amounts CHECK (full_basic_salary_snapshot>0 AND prorated_basic_salary>=0 AND alpha_deduction>=0 AND permission_deduction>=0),
  CONSTRAINT chk_payroll_monthly_summary_currency CHECK (currency_snapshot='IDR'),
  CONSTRAINT fk_payroll_monthly_summary_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_monthly_summary_salary FOREIGN KEY (employee_salary_history_id) REFERENCES employee_salary_histories(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_monthly_daily_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  attendance_record_id BIGINT UNSIGNED NULL,
  employee_salary_history_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  attendance_status_snapshot VARCHAR(30) NOT NULL,
  calendar_day_type_snapshot VARCHAR(30) NOT NULL,
  calendar_reason_type_snapshot VARCHAR(30) NOT NULL,
  is_scheduled TINYINT(1) NOT NULL DEFAULT 0,
  deduction_type VARCHAR(20) NOT NULL DEFAULT 'NONE',
  full_basic_salary_snapshot DECIMAL(18,2) NOT NULL,
  currency_snapshot CHAR(3) NOT NULL,
  worked_minutes_snapshot INT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_monthly_daily_uid (uid),
  UNIQUE KEY uq_payroll_monthly_daily_result_date (payroll_employee_result_id,business_date),
  KEY idx_payroll_monthly_daily_attendance (attendance_record_id),
  KEY idx_payroll_monthly_daily_salary (employee_salary_history_id),
  KEY idx_payroll_monthly_daily_date (business_date),
  CONSTRAINT chk_payroll_monthly_daily_scheduled CHECK (is_scheduled IN (0,1)),
  CONSTRAINT chk_payroll_monthly_daily_deduction CHECK ((deduction_type='NONE') OR (deduction_type='ALPHA' AND is_scheduled=1 AND attendance_status_snapshot='ABSENT') OR (deduction_type='PERMISSION' AND is_scheduled=1 AND attendance_status_snapshot='PERMISSION')),
  CONSTRAINT chk_payroll_monthly_daily_salary_amount CHECK (full_basic_salary_snapshot>0),
  CONSTRAINT chk_payroll_monthly_daily_currency CHECK (currency_snapshot='IDR'),
  CONSTRAINT fk_payroll_monthly_daily_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_monthly_daily_attendance FOREIGN KEY (attendance_record_id) REFERENCES attendance_records(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_monthly_daily_salary FOREIGN KEY (employee_salary_history_id) REFERENCES employee_salary_histories(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_training_production_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  production_transaction_id BIGINT UNSIGNED NOT NULL,
  production_job_id BIGINT UNSIGNED NOT NULL,
  business_date DATE NOT NULL,
  transaction_number_snapshot VARCHAR(60) NOT NULL,
  job_name_snapshot VARCHAR(150) NOT NULL,
  unit_name_snapshot VARCHAR(100) NOT NULL,
  quantity_snapshot DECIMAL(18,4) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_training_production_uid (uid),
  UNIQUE KEY uq_payroll_training_result_transaction (payroll_employee_result_id,production_transaction_id),
  KEY idx_payroll_training_production_transaction (production_transaction_id),
  KEY idx_payroll_training_production_job (production_job_id),
  CONSTRAINT chk_payroll_training_production_quantity CHECK (quantity_snapshot>0),
  CONSTRAINT fk_payroll_training_production_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_training_production_transaction FOREIGN KEY (production_transaction_id) REFERENCES production_transactions(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_training_production_job FOREIGN KEY (production_job_id) REFERENCES production_jobs(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_attendance_summaries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  scheduled_days INT UNSIGNED NOT NULL DEFAULT 0,
  present_days INT UNSIGNED NOT NULL DEFAULT 0,
  absent_days INT UNSIGNED NOT NULL DEFAULT 0,
  leave_days INT UNSIGNED NOT NULL DEFAULT 0,
  sick_days INT UNSIGNED NOT NULL DEFAULT 0,
  permission_days INT UNSIGNED NOT NULL DEFAULT 0,
  holiday_days INT UNSIGNED NOT NULL DEFAULT 0,
  late_minutes INT UNSIGNED NOT NULL DEFAULT 0,
  early_leave_minutes INT UNSIGNED NOT NULL DEFAULT 0,
  worked_minutes INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_attendance_summaries_uid (uid),
  UNIQUE KEY uq_payroll_attendance_result (payroll_employee_result_id),
  CONSTRAINT fk_payroll_attendance_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_employee_component_details (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_employee_result_id BIGINT UNSIGNED NOT NULL,
  payroll_component_type_id BIGINT UNSIGNED NOT NULL,
  component_code_snapshot VARCHAR(50) NOT NULL,
  component_name_snapshot VARCHAR(150) NOT NULL,
  component_category VARCHAR(20) NOT NULL,
  source_type VARCHAR(20) NOT NULL,
  source_id BIGINT UNSIGNED NULL,
  amount DECIMAL(18,2) NOT NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_employee_components_detail_uid (uid),
  KEY idx_payroll_component_result (payroll_employee_result_id),
  KEY idx_payroll_component_type (payroll_component_type_id),
  CONSTRAINT chk_payroll_employee_component_category CHECK (component_category IN ('EARNING', 'DEDUCTION')),
  CONSTRAINT chk_payroll_employee_component_source CHECK (source_type IN ('RECURRING', 'MANUAL', 'SYSTEM')),
  CONSTRAINT chk_payroll_employee_component_amount CHECK (amount >= 0),
  CONSTRAINT fk_payroll_component_result FOREIGN KEY (payroll_employee_result_id) REFERENCES payroll_employee_results (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_component_type_detail FOREIGN KEY (payroll_component_type_id) REFERENCES payroll_component_types (id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_approvals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  payroll_run_id BIGINT UNSIGNED NOT NULL,
  approval_level SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  approval_role VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  requested_by BIGINT UNSIGNED NOT NULL,
  reviewed_at DATETIME(3) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_approvals_uid (uid),
  UNIQUE KEY uq_payroll_approvals_run_level (payroll_run_id, approval_level),
  KEY idx_payroll_approvals_period_run (payroll_period_id, payroll_run_id),
  KEY idx_payroll_approvals_status (status, requested_at),
  CONSTRAINT chk_payroll_approvals_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  CONSTRAINT fk_payroll_approvals_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_approvals_run FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_approvals_period_run FOREIGN KEY (payroll_period_id, payroll_run_id) REFERENCES payroll_runs (payroll_period_id, id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_workflow_actions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  payroll_run_id BIGINT UNSIGNED NOT NULL,
  payroll_approval_id BIGINT UNSIGNED NULL,
  action_type VARCHAR(20) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  reason VARCHAR(500) NULL,
  is_super_admin_override TINYINT(1) NOT NULL DEFAULT 0,
  performed_by BIGINT UNSIGNED NOT NULL,
  performed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_workflow_actions_uid (uid),
  UNIQUE KEY uq_payroll_workflow_actions_idempotency (idempotency_key),
  KEY idx_payroll_workflow_actions_period (payroll_period_id,performed_at),
  KEY idx_payroll_workflow_actions_run (payroll_run_id,performed_at),
  KEY idx_payroll_workflow_actions_approval (payroll_approval_id,performed_at),
  CONSTRAINT chk_payroll_workflow_action_type CHECK (action_type IN ('SUBMIT','WITHDRAW','APPROVE','REJECT','CLOSE')),
  CONSTRAINT chk_payroll_workflow_override CHECK (is_super_admin_override IN (0,1)),
  CONSTRAINT chk_payroll_workflow_reason CHECK ((action_type IN ('WITHDRAW','REJECT') AND reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason))>=5) OR action_type NOT IN ('WITHDRAW','REJECT')),
  CONSTRAINT fk_payroll_workflow_action_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_workflow_action_run FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_workflow_action_approval FOREIGN KEY (payroll_approval_id) REFERENCES payroll_approvals(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_workflow_action_user FOREIGN KEY (performed_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_period_company_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  company_name VARCHAR(150) NOT NULL,
  legal_address VARCHAR(500) NOT NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(191) NULL,
  website VARCHAR(255) NULL,
  tax_number VARCHAR(50) NULL,
  logo_file_uid CHAR(36) NULL,
  snapshot_source VARCHAR(30) NOT NULL,
  snapped_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  snapped_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_period_company_snapshots_uid (uid),
  UNIQUE KEY uq_payroll_period_company_snapshots_period (payroll_period_id),
  CONSTRAINT chk_payroll_company_snapshot_source CHECK (snapshot_source IN ('CLOSE','LEGACY_BACKFILL')),
  CONSTRAINT fk_payroll_company_snapshot_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_company_snapshot_user FOREIGN KEY (snapped_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payroll_output_audits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  payroll_period_id BIGINT UNSIGNED NOT NULL,
  payroll_run_id BIGINT UNSIGNED NOT NULL,
  output_type VARCHAR(30) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  employee_result_count INT UNSIGNED NOT NULL DEFAULT 0,
  selection_json JSON NULL,
  checksum_sha256 CHAR(64) NULL,
  generated_by BIGINT UNSIGNED NOT NULL,
  generated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payroll_output_audits_uid (uid),
  UNIQUE KEY uq_payroll_output_audits_idempotency (idempotency_key),
  KEY idx_payroll_output_audits_period (payroll_period_id,generated_at),
  KEY idx_payroll_output_audits_run (payroll_run_id,generated_at),
  CONSTRAINT chk_payroll_output_audit_type CHECK (output_type IN ('SUMMARY_EXPORT','PAYMENT_EXPORT','SLIP_PRINT')),
  CONSTRAINT fk_payroll_output_audit_period FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_output_audit_run FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_payroll_output_audit_user FOREIGN KEY (generated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- G. AUDIT TRAIL
-- ============================================================================

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  site_id BIGINT UNSIGNED NULL,
  module VARCHAR(50) NOT NULL,
  action VARCHAR(30) NOT NULL,
  table_name VARCHAR(100) NOT NULL,
  record_id BIGINT UNSIGNED NULL,
  record_uid CHAR(36) NULL,
  description VARCHAR(500) NULL,
  reason VARCHAR(500) NULL,
  before_data JSON NULL,
  after_data JSON NULL,
  request_id VARCHAR(100) NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(500) NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_by BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  updated_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_audit_logs_uid (uid),
  KEY idx_audit_logs_record (table_name, record_id),
  KEY idx_audit_logs_record_uid (record_uid),
  KEY idx_audit_logs_user_time (user_id, occurred_at),
  KEY idx_audit_logs_site_time (site_id, occurred_at),
  KEY idx_audit_logs_module_action (module, action, occurred_at),
  KEY idx_audit_logs_request (request_id),
  CONSTRAINT chk_audit_logs_action CHECK (action IN ('CREATE', 'UPDATE', 'DELETE', 'VOID', 'APPROVE', 'REJECT', 'LOGIN', 'LOGOUT', 'EXPORT', 'PRINT', 'CLOSE', 'OTHER')),
  CONSTRAINT fk_audit_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_audit_logs_site FOREIGN KEY (site_id) REFERENCES sites (id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- H. SEED DATA DASAR
-- ============================================================================

INSERT INTO sites (uid, code, employee_number_prefix, name, address, city, province, timezone)
VALUES
  (UUID(), 'JEPARA', 'KDS', 'Site Jepara', 'Jl Jepara Kudus No 149.', 'Jepara', 'Jawa Tengah', 'Asia/Jakarta'),
  (UUID(), 'SEMARANG', 'SMG', 'Site Semarang', 'Jl Jend Sudirman No 114.', 'Semarang', 'Jawa Tengah', 'Asia/Jakarta'),
  (UUID(), 'KLATEN', 'SLO', 'Site Klaten', 'Jl Mayjen Suprapto No 195.', 'Klaten', 'Jawa Tengah', 'Asia/Jakarta');

INSERT INTO roles (uid, code, name, description, is_system)
VALUES
  (UUID(), 'SUPER_ADMIN', 'Super Admin', 'Akses penuh konfigurasi dan seluruh site.', 1),
  (UUID(), 'DIRECTOR', 'Direksi / Owner', 'Monitoring dan laporan lintas site.', 1),
  (UUID(), 'HR_OFFICER', 'HR Officer', 'Mengelola karyawan, kontrak, mutasi, dan attendance.', 1),
  (UUID(), 'PRODUCTION_ADMIN', 'Admin Produksi', 'Mengelola transaksi dan koreksi setoran produksi.', 1),
  (UUID(), 'PAYROLL_FINANCE', 'Finance / Payroll', 'Simulasi, validasi, approval, dan closing payroll.', 1),
  (UUID(), 'QC', 'QC Produksi', 'Scan, lihat, koreksi dan void Produksi berdasarkan akses site dan modul.', 1),
  (UUID(), 'SITE_SUPERVISOR', 'Supervisor / PIC Site', 'Monitoring site dan approval koreksi operasional.', 1);

INSERT INTO employee_types (uid, code, name, payroll_basis, pay_frequency, description)
VALUES
  (UUID(), 'BORONGAN', 'Pekerja Borongan', 'PIECE_RATE', 'WEEKLY', 'Pekerja produksi yang dibayar berdasarkan hasil kerja.'),
  (UUID(), 'HARIAN', 'Karyawan Harian', 'TIME_BASED', 'WEEKLY', 'Karyawan dengan tarif harian berdasarkan Attendance PRESENT.'),
  (UUID(), 'BULANAN', 'Karyawan Bulanan', 'TIME_BASED', 'MONTHLY', 'Staff/non-produksi yang dibayar bulanan dan dapat menggunakan aturan shift.'),
  (UUID(), 'TRAINING', 'Pekerja Training', 'TIME_BASED', 'WEEKLY', 'Pekerja masa pelatihan dengan tarif harian; hasil Produksi hanya untuk monitoring.');

-- Reserved import-only archive type. Never expose in operational selectors.
INSERT INTO employee_types(uid,code,name,payroll_basis,pay_frequency,is_active,description)
VALUES(UUID(),'LEGACY_UNKNOWN','-','TIME_BASED','WEEKLY',0,'Khusus arsip legacy import Owner; jenis sumber kosong.');

INSERT INTO payroll_policy_versions(
  uid,site_id,employee_type_code,wage_basis,pay_frequency,cutoff_type,
  cutoff_day,week_starts_on,prorate_basis,attendance_pay_rule,
  deduction_divisor,rounding_mode,rounding_scale,currency,status,notes
)
SELECT UUID(),s.id,m.employee_type_code,m.wage_basis,m.pay_frequency,m.cutoff_type,
       NULL,1,m.prorate_basis,m.attendance_pay_rule,m.deduction_divisor,
       'HALF_UP',0,'IDR','ACTIVE','Policy awal M5A1.'
FROM sites s JOIN (
  SELECT 'BORONGAN' employee_type_code,'PIECE_RATE' wage_basis,'WEEKLY' pay_frequency,'WEEK_END' cutoff_type,'NONE' prorate_basis,'INFORMATIONAL' attendance_pay_rule,'NONE' deduction_divisor
  UNION ALL SELECT 'HARIAN','TIME_BASED','WEEKLY','WEEK_END','NONE','PRESENT_ONLY','NONE'
  UNION ALL SELECT 'TRAINING','TIME_BASED','WEEKLY','WEEK_END','NONE','PRESENT_ONLY','NONE'
  UNION ALL SELECT 'BULANAN','TIME_BASED','MONTHLY','LAST_DAY','CALENDAR_ELIGIBLE','MONTHLY_DEDUCTION','SCHEDULED_WORKDAYS'
) m WHERE s.is_active=1;

INSERT INTO employee_statuses (uid, code, name, allows_attendance, allows_production)
VALUES
  (UUID(), 'ACTIVE', 'Aktif', 1, 1),
  (UUID(), 'RESIGNED', 'Resign', 0, 0),
  (UUID(), 'INACTIVE', 'Nonaktif', 0, 0);

INSERT INTO contract_types (uid, code, name, description)
VALUES
  (UUID(), 'PKWT', 'Perjanjian Kerja Waktu Tertentu', 'Kontrak kerja dengan masa berlaku tertentu.'),
  (UUID(), 'PKWTT', 'Perjanjian Kerja Waktu Tidak Tertentu', 'Hubungan kerja tanpa batas waktu tertentu.'),
  (UUID(), 'OTHER', 'Kontrak Lainnya', 'Dokumen kontrak di luar PKWT dan PKWTT.'),
  (UUID(), 'TRAINING', 'Training', 'Kontrak atau kesepakatan selama masa pelatihan.'),
  (UUID(), 'PROJECT', 'Project', 'Kontrak kerja untuk proyek tertentu.'),
  (UUID(), 'RETAIN', 'Retain', 'Kontrak retensi atau perpanjangan masa kerja.');

INSERT INTO shifts
  (uid, site_id, code, name, start_time, end_time, crosses_midnight, late_tolerance_minutes, early_leave_tolerance_minutes, is_active)
SELECT
  UUID(), s.id, 'BORONGAN_DEFAULT', 'Shift Borongan', '06:00:00', '15:00:00', 0, 15, 15, 1
FROM sites s
WHERE s.code IN ('JEPARA', 'SEMARANG', 'KLATEN');

-- Kalender resmi 2026 berdasarkan SKB Menteri Agama No. 1497/2025,
-- Menteri Ketenagakerjaan No. 2/2025, dan Menteri PANRB No. 5/2025.
-- COLLECTIVE_LEAVE hanya katalog; site wajib memilihnya secara eksplisit.
INSERT INTO attendance_calendar_events
  (uid,event_date,event_type,name,source_document,source_url)
VALUES
  (UUID(),'2026-01-01','NATIONAL_HOLIDAY','Tahun Baru 2026 Masehi','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-01-16','NATIONAL_HOLIDAY','Isra Mikraj Nabi Muhammad SAW','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-02-17','NATIONAL_HOLIDAY','Tahun Baru Imlek 2577 Kongzili','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-19','NATIONAL_HOLIDAY','Hari Suci Nyepi Tahun Baru Saka 1948','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-21','NATIONAL_HOLIDAY','Hari Raya Idul Fitri 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-22','NATIONAL_HOLIDAY','Hari Raya Idul Fitri 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-04-03','NATIONAL_HOLIDAY','Wafat Yesus Kristus','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-04-05','NATIONAL_HOLIDAY','Kebangkitan Yesus Kristus (Paskah)','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-05-01','NATIONAL_HOLIDAY','Hari Buruh Internasional','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-05-14','NATIONAL_HOLIDAY','Kenaikan Yesus Kristus','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-05-27','NATIONAL_HOLIDAY','Hari Raya Idul Adha 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-05-31','NATIONAL_HOLIDAY','Hari Raya Waisak 2570 BE','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-06-01','NATIONAL_HOLIDAY','Hari Lahir Pancasila','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-06-16','NATIONAL_HOLIDAY','1 Muharam 1448 H Tahun Baru Islam','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-08-17','NATIONAL_HOLIDAY','Hari Proklamasi Kemerdekaan RI','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-08-25','NATIONAL_HOLIDAY','Maulid Nabi Muhammad SAW','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-12-25','NATIONAL_HOLIDAY','Kelahiran Yesus Kristus','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-02-16','COLLECTIVE_LEAVE','Cuti Bersama Tahun Baru Imlek 2577 Kongzili','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-18','COLLECTIVE_LEAVE','Cuti Bersama Hari Suci Nyepi','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-20','COLLECTIVE_LEAVE','Cuti Bersama Hari Raya Idul Fitri 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-23','COLLECTIVE_LEAVE','Cuti Bersama Hari Raya Idul Fitri 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-03-24','COLLECTIVE_LEAVE','Cuti Bersama Hari Raya Idul Fitri 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-05-15','COLLECTIVE_LEAVE','Cuti Bersama Kenaikan Yesus Kristus','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-05-28','COLLECTIVE_LEAVE','Cuti Bersama Hari Raya Idul Adha 1447 H','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045'),
  (UUID(),'2026-12-24','COLLECTIVE_LEAVE','Cuti Bersama Kelahiran Yesus Kristus','SKB 3 Menteri No. 1497/2025, 2/2025, dan 5/2025','https://jdih.menpan.go.id/dokumen-hukum/keputusan-bersama-menteri-agama-menteri-ketenagakerjaan-dan-menteri-pendayagunaan-aparatur-negara-2045');

INSERT INTO work_units (uid, code, name, decimal_precision)
VALUES
  (UUID(), 'PCS', 'Pcs / Batang', 0),
  (UUID(), 'PACK', 'Pak', 0),
  (UUID(), 'BOX', 'Box', 0),
  (UUID(), 'KG', 'Kilogram', 2),
  (UUID(), 'UNIT', 'Unit', 2);

INSERT INTO payroll_component_types
  (uid, code, name, component_category, calculation_method, is_taxable, description)
VALUES
  (UUID(), 'BONUS', 'Bonus', 'EARNING', 'MANUAL', 0, 'Penambahan pendapatan manual atau berdasarkan kebijakan.'),
  (UUID(), 'INCENTIVE', 'Insentif', 'EARNING', 'MANUAL', 0, 'Insentif tambahan yang diinput manual per periode Payroll.'),
  (UUID(), 'ALLOWANCE', 'Tunjangan', 'EARNING', 'FIXED', 0, 'Tunjangan tetap atau berkala.'),
  (UUID(), 'OTHER_EARNING', 'Pendapatan Lainnya', 'EARNING', 'MANUAL', 0, 'Komponen pendapatan lain.'),
  (UUID(), 'PENALTY', 'Penalti', 'DEDUCTION', 'MANUAL', 0, 'Pengurangan berdasarkan aturan operasional.'),
  (UUID(), 'LOAN', 'Potongan Pinjaman', 'DEDUCTION', 'MANUAL', 0, 'Potongan pinjaman karyawan.'),
  (UUID(), 'OTHER_DEDUCTION', 'Potongan Lainnya', 'DEDUCTION', 'MANUAL', 0, 'Komponen potongan lain.'),
  (UUID(), 'MONTHLY_ALPHA_DEDUCTION', 'Potongan Alpha Bulanan', 'DEDUCTION', 'FORMULA', 0, 'Potongan otomatis Alpha berdasarkan gaji pokok dan hari kerja terjadwal periode.'),
  (UUID(), 'MONTHLY_PERMISSION_DEDUCTION', 'Potongan Izin Bulanan', 'DEDUCTION', 'FORMULA', 0, 'Potongan otomatis Izin berdasarkan gaji pokok dan hari kerja terjadwal periode.'),
  (UUID(), 'BPJS_HEALTH_EMPLOYEE', 'BPJS Kesehatan Karyawan', 'DEDUCTION', 'FORMULA', 0, 'Potongan BPJS Kesehatan bagian karyawan dari snapshot sistem.'),
  (UUID(), 'BPJS_JHT_EMPLOYEE', 'JHT Karyawan', 'DEDUCTION', 'FORMULA', 0, 'Potongan JHT bagian karyawan dari snapshot sistem.'),
  (UUID(), 'BPJS_JP_EMPLOYEE', 'Jaminan Pensiun Karyawan', 'DEDUCTION', 'FORMULA', 0, 'Potongan JP bagian karyawan dari snapshot sistem.');

INSERT INTO permissions (uid, code, module, name)
VALUES
  (UUID(), 'dashboard.view', 'dashboard', 'Lihat Dashboard'),
  (UUID(), 'employees.view', 'employees', 'Lihat Karyawan'),
  (UUID(), 'employees.manage', 'employees', 'Kelola Karyawan'),
  (UUID(), 'recruitment.view', 'recruitment', 'Lihat Rekrutmen'),
  (UUID(), 'recruitment.manage', 'recruitment', 'Kelola Rekrutmen'),
  (UUID(), 'attendance.view', 'attendance', 'Lihat Attendance'),
  (UUID(), 'attendance.scan', 'attendance', 'Scan Attendance'),
  (UUID(), 'attendance.correct', 'attendance', 'Koreksi Attendance'),
  (UUID(), 'attendance.approve', 'attendance', 'Setujui Koreksi Attendance'),
  (UUID(), 'attendance.manage_shift', 'attendance', 'Kelola Shift Attendance'),
  (UUID(), 'attendance.manage_device', 'attendance', 'Kelola Perangkat Attendance'),
  (UUID(), 'attendance.manage_calendar', 'attendance', 'Kelola Kalender Attendance'),
  (UUID(), 'attendance.finalize', 'attendance', 'Finalisasi Attendance'),
  (UUID(), 'attendance.export', 'attendance', 'Ekspor Attendance'),
  (UUID(), 'production.view', 'production', 'Lihat Produksi'),
  (UUID(), 'production.scan', 'production', 'Input Setoran Produksi'),
  (UUID(), 'production.correct', 'production', 'Koreksi Setoran Produksi'),
  (UUID(), 'production.export', 'production', 'Ekspor Rekap Produksi'),
  (UUID(), 'production.manage_master', 'production', 'Kelola Master Produksi'),
  (UUID(), 'payroll.view', 'payroll', 'Lihat Payroll'),
  (UUID(), 'payroll.calculate', 'payroll', 'Hitung Payroll'),
  (UUID(), 'payroll.approve', 'payroll', 'Approve Payroll'),
  (UUID(), 'payroll.close', 'payroll', 'Closing Payroll'),
  (UUID(), 'payroll.export', 'payroll', 'Ekspor Rekap Payroll'),
  (UUID(), 'payroll.payment_export', 'payroll', 'Ekspor Daftar Pembayaran Payroll'),
  (UUID(), 'payroll.print', 'payroll', 'Cetak Slip Payroll'),
  (UUID(), 'payroll.policy.view', 'payroll', 'Lihat Kebijakan Payroll'),
  (UUID(), 'payroll.policy.manage', 'payroll', 'Kelola Kebijakan Payroll'),
  (UUID(), 'payroll.rate.manage', 'payroll', 'Kelola Tarif Waktu Payroll'),
  (UUID(), 'documents.manage', 'documents', 'Kelola Dokumen'),
  (UUID(), 'reports.view', 'reports', 'Lihat Laporan'),
  (UUID(), 'users.manage', 'users', 'Kelola User dan Hak Akses'),
  (UUID(), 'settings.manage', 'settings', 'Kelola Pengaturan Sistem'),
  (UUID(), 'audit.view', 'audit', 'Lihat Audit Trail');

-- Super Admin mendapatkan seluruh permission awal.
INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'SUPER_ADMIN';

-- Matriks akses awal Attendance.
INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p ON p.module = 'attendance'
WHERE r.code = 'HR_OFFICER';

-- HR Officer mengelola data Karyawan sesuai pembatasan site miliknya.
INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p
  ON p.code IN ('employees.view', 'employees.manage', 'documents.manage')
WHERE r.code = 'HR_OFFICER';

-- HR Officer mengelola Rekrutmen sesuai pembatasan site. Super Admin sudah
-- memperoleh permission ini melalui matriks seluruh permission di atas.
INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p ON p.module = 'recruitment'
WHERE r.code = 'HR_OFFICER';

INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p
  ON p.code IN ('attendance.view', 'attendance.scan', 'attendance.export')
WHERE r.code = 'SITE_SUPERVISOR';

-- Matriks akses awal Produksi Borongan.
INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p
  ON p.code IN (
    'production.view',
    'production.scan',
    'production.correct',
    'production.export'
  )
WHERE r.code = 'PRODUCTION_ADMIN';

INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'production.view'
WHERE r.code IN (
  'DIRECTOR',
  'HR_OFFICER',
  'PAYROLL_FINANCE',
  'SITE_SUPERVISOR'
);

INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'production.export'
WHERE r.code IN (
  'DIRECTOR',
  'PAYROLL_FINANCE'
);

INSERT INTO role_permissions (uid,role_id,permission_id)
SELECT UUID(),r.id,p.id FROM roles r JOIN permissions p ON p.code IN ('production.view','production.scan','production.correct') WHERE r.code='QC';

-- Matriks akses awal Payroll.
INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p
  ON p.code IN ('payroll.view', 'payroll.calculate', 'payroll.close', 'payroll.export', 'payroll.payment_export', 'payroll.print', 'payroll.policy.view', 'payroll.rate.manage')
WHERE r.code = 'PAYROLL_FINANCE';

INSERT INTO role_permissions (uid, role_id, permission_id)
SELECT UUID(), r.id, p.id
FROM roles r
JOIN permissions p
  ON p.code IN ('payroll.view', 'payroll.approve', 'payroll.export', 'payroll.policy.view')
WHERE r.code = 'DIRECTOR';

-- Pengaturan global awal.
INSERT INTO system_settings (uid, site_id, setting_key, setting_value, description)
VALUES
  (UUID(), NULL, 'business.timezone', JSON_OBJECT('value', 'Asia/Jakarta'), 'Timezone bisnis utama.'),
  (UUID(), NULL, 'attendance.production_requires_presence', JSON_OBJECT('value', TRUE), 'Setoran produksi mensyaratkan attendance pada tanggal yang sama.'),
  (UUID(), NULL, 'payroll.allow_post_close_correction', JSON_OBJECT('value', FALSE), 'Koreksi setelah payroll closing dinonaktifkan pada scope awal.'),
  (UUID(), NULL, 'file.max_upload_mb', JSON_OBJECT('value', 10), 'Batas ukuran upload file awal dalam MB.'),
  (
    UUID(),
    NULL,
    'contract.pkwt.first_party',
    JSON_OBJECT(
      'companyName', 'PT Restu Sejati Inti Abadi',
      'directorName', 'Budi Wicaksono Yuwono',
      'directorTitle', 'Direktur',
      'headOfficeAddress', 'Jl. Industri Terboyo Blok F, Desa/Kelurahan Trimulyo, Kec. Genuk, Kota Semarang, Jawa Tengah'
    ),
    'Identitas pihak pertama pada template cetak PKWT.'
  ),
  (
    UUID(),
    NULL,
    'company.profile',
    JSON_OBJECT(
      'companyName', 'PT Restu Sejati Inti Abadi',
      'legalAddress', 'Jl. Industri Terboyo Blok F, Desa/Kelurahan Trimulyo, Kec. Genuk, Kota Semarang, Jawa Tengah',
      'phone', '',
      'email', '',
      'website', '',
      'taxNumber', '',
      'logoFileUid', NULL
    ),
    'Profil global perusahaan.'
  );

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================================
-- END OF SCHEMA
-- Setelah eksekusi, aplikasi wajib membuat user Super Admin pertama dengan
-- password hash Argon2id/bcrypt dan menghubungkannya ke role SUPER_ADMIN.
-- ============================================================================


-- Monthly BPJS deduction transfer; policy remains owned by home site.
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


-- Perbantuan antar-site: date-effective operational projections.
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

ALTER TABLE payroll_time_details ADD CONSTRAINT fk_payroll_time_assistance FOREIGN KEY (site_assistance_id) REFERENCES employee_site_assistances(id) ON UPDATE CASCADE ON DELETE RESTRICT;
