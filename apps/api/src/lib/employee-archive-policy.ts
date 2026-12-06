// Recognize the approved import only. Ordinary nonactive registrations must
// continue through onboarding; imported ACTIVE workers are operational too.
export const klatenLegacySourceHash = 'f5b8dd224012b1f3f439e8bbed65f15146784ef2e0ec0b7e14a8af28fdf55afc'
export const klatenRefreshSourceHash = '23072fdc7ad10b231390dd2ba71c54407d56aefc2042e67c177757dbaf4613da'
export const jeparaRefreshSourceHash = '977e6a7cec5f897ac4260ff6f408ec61276039e3a74cc798ed1526794e9ca815'
export const semarangRefreshSourceHash = 'c19bcc54a7a3025748501bbe9d54eca0d10b45038b58f2cba377151c471075f5'
function legacyFieldSql(employee: string, path: string) {
  return `COALESCE(JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(${employee}.notes),${employee}.notes,'{}'),'$.legacyImport.${path}')),'')`
}
function refreshImportSql(employee: string) {
  return `(${legacyFieldSql(employee, 'sourceHash')} IN ('${klatenRefreshSourceHash}','${jeparaRefreshSourceHash}','${semarangRefreshSourceHash}') AND ${legacyFieldSql(employee, 'sourceSheet')}='DATABASE KARYAWAN')`
}
export function legacyImportSql(employee = 'e') {
  return `(${legacyFieldSql(employee, 'sourceHash')}='${klatenLegacySourceHash}' OR ${refreshImportSql(employee)})`
}
export function legacyArchiveOriginSql(employee = 'e') {
  return `((${legacyFieldSql(employee, 'sourceHash')}='${klatenLegacySourceHash}' AND ${legacyFieldSql(employee, 'raw."12:STATUS (Aktif/Tidak Aktif)"')} IN ('NON AKTIF','RESIGN'))
    OR (${refreshImportSql(employee)} AND UPPER(TRIM(${legacyFieldSql(employee, 'raw."14:STATUS (Aktif/Tidak Aktif)"')})) IN ('TIDAK AKTIF','NON AKTIF','RESIGN')))`
}
// Exemption is ONLY from incomplete-onboarding reminders with no live workflow.
// Do not use this predicate to remove historical transactions or real conflicts.
export function actionableEmployeeSql(employee = 'e', type = 'et', status = 'es') {
  return `(${type}.code IN ('BORONGAN','HARIAN','BULANAN','TRAINING') AND NOT (
    ${status}.code IN ('INACTIVE','RESIGNED') AND ${legacyArchiveOriginSql(employee)}
    AND NOT EXISTS(SELECT 1 FROM employee_contracts archive_workflow
      WHERE archive_workflow.employee_id=${employee}.id AND archive_workflow.status<>'CANCELLED')
  ))`
}
export function isLegacyImport(notes: unknown): boolean {
  const origin = parsedNotes(notes)?.legacyImport
  return origin?.sourceHash === klatenLegacySourceHash
    || ([klatenRefreshSourceHash, jeparaRefreshSourceHash, semarangRefreshSourceHash].includes(origin?.sourceHash ?? '') && origin?.sourceSheet === 'DATABASE KARYAWAN')
}
function parsedNotes(notes: unknown): { legacyImport?: { sourceHash?: string; sourceSheet?: string; raw?: Record<string,string> }; operationalNotes?: string } | undefined {
  try { return typeof notes === 'string' ? JSON.parse(notes) : typeof notes === 'object' && notes !== null ? notes : undefined } catch { return undefined }
}
export function employeeNotesForDisplay(notes: unknown) {
  const parsed = parsedNotes(notes)
  return parsed?.legacyImport ? parsed.operationalNotes ?? null : notes
}
// Never accept legacy provenance supplied by a normal API caller.
export function employeeNoteInput(notes: unknown): string | null {
  const displayed = employeeNotesForDisplay(notes)
  if (parsedNotes(displayed)?.legacyImport) return null
  return typeof displayed === 'string' && displayed.trim() ? displayed : null
}
