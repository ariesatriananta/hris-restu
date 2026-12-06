import { boolean, bigint, date, datetime, index, int, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'

const audit = {
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
  updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull(),
}
export const users = mysqlTable('users', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(), uid: varchar('uid', { length: 36 }).notNull(), username: varchar('username', { length: 100 }).notNull(), email: varchar('email', { length: 191 }), passwordHash: varchar('password_hash', { length: 255 }).notNull(), fullName: varchar('full_name', { length: 150 }).notNull(), status: varchar('status', { length: 20 }).notNull(), failedLoginAttempts: int('failed_login_attempts', { unsigned: true }).notNull(), lockedUntil: datetime('locked_until', { mode: 'date', fsp: 3 }), lastLoginAt: datetime('last_login_at', { mode: 'date', fsp: 3 }), ...audit,
})
export const sites = mysqlTable('sites', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(),
  uid: varchar('uid', { length: 36 }).notNull(),
  code: varchar('code', { length: 20 }).notNull(),
  employeeNumberPrefix: varchar('employee_number_prefix', { length: 3 }).notNull(),
  name: varchar('name', { length: 100 }).notNull(),
  ...audit,
})
export const employeeNumberSequences = mysqlTable('employee_number_sequences', {
  siteId: bigint('site_id', { mode: 'number', unsigned: true }).notNull(),
  joinDate: date('join_date', { mode: 'string' }).notNull(),
  lastSequence: int('last_sequence', { unsigned: true }).notNull(),
  ...audit,
})
export const cronRuns = mysqlTable('cron_runs', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(),
  uid: varchar('uid', { length: 36 }).notNull(),
  jobCode: varchar('job_code', { length: 50 }).notNull(),
  businessDate: date('business_date', { mode: 'string' }).notNull(),
  status: varchar('status', { length: 20 }).notNull(),
  errorMessage: varchar('error_message', { length: 500 }),
  startedAt: datetime('started_at', { mode: 'date', fsp: 3 }).notNull(),
  finishedAt: datetime('finished_at', { mode: 'date', fsp: 3 }),
}, (table) => [uniqueIndex('uq_cron_runs_uid').on(table.uid)])
export const employees = mysqlTable('employees', {
  identityUid: varchar('identity_uid', { length: 36 }),
  previousEmployeeId: bigint('previous_employee_id', { mode: 'number', unsigned: true }),
  isPocokan: boolean('is_pocokan').notNull().default(false),
  originFactory: varchar('origin_factory', { length: 150 }),
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(),
  uid: varchar('uid', { length: 36 }).notNull(),
  rtrw: varchar('rtrw', { length: 7 }),
  kelurahan: varchar('kelurahan', { length: 100 }),
  kecamatan: varchar('kecamatan', { length: 100 }),
  email: varchar('email', { length: 191 }),
  // Unknown historical date on owner-imported legacy archives only.
  joinDate: date('join_date', { mode: 'string' }),
  joinDateTraining: date('join_date_training', { mode: 'string' }),
  joinDateBorong: date('join_date_borong', { mode: 'string' }),
}, (table) => [index('idx_employees_email').on(table.email), index('idx_employees_identity').on(table.identityUid), uniqueIndex('uq_employees_previous').on(table.previousEmployeeId)])
export const employeeIdentityKeys = mysqlTable('employee_identity_keys', {
  kind: mysqlEnum('kind', ['NIK', 'EMAIL']).notNull(),
  value: varchar('value', { length: 191 }).notNull(),
  identityUid: varchar('identity_uid', { length: 36 }).notNull(),
}, (table) => [uniqueIndex('uq_employee_identity_key').on(table.kind, table.value), index('idx_employee_identity_keys_identity').on(table.identityUid)])
export const scheduledEmployeeMutations = mysqlTable('scheduled_employee_mutations', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(),
  uid: varchar('uid', { length: 36 }).notNull(),
  employeeId: bigint('employee_id', { mode: 'number', unsigned: true }).notNull(),
  baseHistoryId: bigint('base_history_id', { mode: 'number', unsigned: true }).notNull(),
  targetSiteId: bigint('target_site_id', { mode: 'number', unsigned: true }).notNull(),
  targetDepartmentId: bigint('target_department_id', { mode: 'number', unsigned: true }),
  targetPositionId: bigint('target_position_id', { mode: 'number', unsigned: true }),
  targetProductionModuleSectionId: bigint('target_production_module_section_id', { mode: 'number', unsigned: true }),
  targetEmployeeTypeId: bigint('target_employee_type_id', { mode: 'number', unsigned: true }).notNull(),
  effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
  changeType: varchar('change_type', { length: 30 }).notNull(),
  status: varchar('status', { length: 20 }).notNull(),
  failureReason: varchar('failure_reason', { length: 500 }),
  appliedAt: datetime('applied_at', { mode: 'date', fsp: 3 }),
  cancelledAt: datetime('cancelled_at', { mode: 'date', fsp: 3 }),
  ...audit,
}, (table) => [uniqueIndex('uq_scheduled_employee_mutations_uid').on(table.uid)])
export const scheduledEmployeeStatusChanges = mysqlTable('scheduled_employee_status_changes', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(),
  uid: varchar('uid', { length: 36 }).notNull(),
  employeeId: bigint('employee_id', { mode: 'number', unsigned: true }).notNull(),
  contractId: bigint('contract_id', { mode: 'number', unsigned: true }),
  action: varchar('action', { length: 20 }).notNull(),
  effectiveDate: date('effective_date', { mode: 'string' }).notNull(),
  reason: varchar('reason', { length: 500 }).notNull(),
  status: varchar('status', { length: 20 }).notNull(),
  failureReason: varchar('failure_reason', { length: 500 }),
  appliedAt: datetime('applied_at', { mode: 'date', fsp: 3 }),
  cancelledAt: datetime('cancelled_at', { mode: 'date', fsp: 3 }),
  ...audit,
}, (table) => [uniqueIndex('uq_scheduled_employee_status_changes_uid').on(table.uid)])
export const contractTypes = mysqlTable('contract_types', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(),
  uid: varchar('uid', { length: 36 }).notNull(),
  code: varchar('code', { length: 30 }).notNull(),
  name: varchar('name', { length: 100 }).notNull(),
  description: varchar('description', { length: 255 }),
  isActive: int('is_active', { unsigned: true }).notNull(),
  ...audit,
})
export const userSessions = mysqlTable('user_sessions', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(), uid: varchar('uid', { length: 36 }).notNull(), userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(), refreshTokenHash: varchar('refresh_token_hash', { length: 255 }).notNull(), deviceName: varchar('device_name', { length: 150 }), ipAddress: varchar('ip_address', { length: 45 }), userAgent: varchar('user_agent', { length: 500 }), expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(), lastUsedAt: datetime('last_used_at', { mode: 'date', fsp: 3 }), revokedAt: datetime('revoked_at', { mode: 'date', fsp: 3 }), revokeReason: varchar('revoke_reason', { length: 255 }), ...audit,
})
export const files = mysqlTable('files', {
  id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(), uid: varchar('uid', { length: 36 }).notNull(), storageProvider: varchar('storage_provider', { length: 20 }).notNull(), storagePath: varchar('storage_path', { length: 500 }).notNull(), originalName: varchar('original_name', { length: 255 }).notNull(), storedName: varchar('stored_name', { length: 255 }).notNull(), mimeType: varchar('mime_type', { length: 150 }).notNull(), extension: varchar('extension', { length: 20 }), sizeBytes: bigint('size_bytes', { mode: 'number', unsigned: true }).notNull(), checksumSha256: varchar('checksum_sha256', { length: 64 }), visibility: varchar('visibility', { length: 20 }).notNull(), uploadedBy: bigint('uploaded_by', { mode: 'number', unsigned: true }), ...audit,
})
export const auditLogs = mysqlTable('audit_logs', { id: bigint('id', { mode: 'number', unsigned: true }).primaryKey().autoincrement(), uid: varchar('uid', { length: 36 }).notNull(), userId: bigint('user_id', { mode: 'number', unsigned: true }), action: varchar('action', { length: 100 }).notNull(), module: varchar('module', { length: 50 }).notNull(), entityType: varchar('entity_type', { length: 100 }), entityUid: varchar('entity_uid', { length: 36 }), description: text('description'), ...audit })
