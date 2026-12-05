import type { RowDataPacket } from 'mysql2'
import type { PoolConnection } from 'mysql2/promise'
import { addBusinessDays } from './contract-lifecycle-policy.js'
import { ApiError } from './errors.js'

export type TrainingTransitionMetadata = {
  version: 1
  mutationUid: string
  sourceContractUid: string
  effectiveFrom: string
  baseHistoryId: number
  targetSiteId: number
  targetTypeId: number
  targetPositionId: number | null
  targetDepartmentId: number | null
  targetWorkGroupId: number | null
  targetProductionModuleSectionId: number | null
}

export function transitionMetadata(value: unknown): TrainingTransitionMetadata | undefined {
  let terms: unknown = value
  try { if (typeof terms === 'string') terms = JSON.parse(terms) } catch { return undefined }
  if (!terms || typeof terms !== 'object') return undefined
  const meta = (terms as { scheduledTrainingTransition?: TrainingTransitionMetadata }).scheduledTrainingTransition
  if (!meta || meta.version !== 1 || typeof meta.mutationUid !== 'string' ||
      typeof meta.sourceContractUid !== 'string' || typeof meta.effectiveFrom !== 'string') return undefined
  return meta
}

async function trainingSource(conn: PoolConnection, employeeId: number, effectiveFrom: string) {
  const [sources] = await conn.query<RowDataPacket[]>(
    `SELECT c.id,c.uid,c.contract_number contractNumber,c.status,
            DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate
       FROM employee_contracts c JOIN contract_types ct ON ct.id=c.contract_type_id
      WHERE c.employee_id=? AND ct.code='TRAINING' AND c.status IN ('ACTIVE','EXPIRED')
        AND c.end_date=DATE_SUB(?,INTERVAL 1 DAY) FOR UPDATE`, [employeeId,effectiveFrom])
  if (sources.length !== 1) throw new ApiError(409,
    'Transisi Training ke Borongan wajib dimulai tepat sehari setelah kontrak Training berakhir normal.')
  return sources[0]
}

export async function assertNoLinkedTransitionContract(conn: PoolConnection, mutationUid: string) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT c.uid FROM employee_contracts c
      WHERE c.status<>'CANCELLED'
        AND JSON_UNQUOTE(JSON_EXTRACT(c.terms_json,'$.scheduledTrainingTransition.mutationUid'))=? FOR UPDATE`, [mutationUid])
  if (rows[0]) throw new ApiError(409,
    'Batalkan PKWT yang terkait terlebih dahulu sebelum mengubah atau membatalkan jadwal mutasi.')
}

export async function assertTypeChangeContractBoundary(
  conn: PoolConnection, employeeId: number, currentType: string, targetType: string,
  effectiveFrom: string, options: { mutationUid?: string } = {}
) {
  const [contracts] = await conn.query<RowDataPacket[]>(
    `SELECT c.id,c.uid,c.contract_number contractNumber,c.status,c.terms_json termsJson,
            ct.code contractType,DATE_FORMAT(c.end_date,'%Y-%m-%d') endDate
       FROM employee_contracts c JOIN contract_types ct ON ct.id=c.contract_type_id
      WHERE c.employee_id=? AND c.status IN ('DRAFT','SCHEDULED','ACTIVE') FOR UPDATE`, [employeeId])
  if (!contracts.length) return
  if (currentType === 'TRAINING' && targetType === 'BORONGAN') {
    const source = await trainingSource(conn, employeeId, effectiveFrom)
    const invalid = contracts.find(c => Number(c.id) !== Number(source.id) &&
      !(options.mutationUid && transitionMetadata(c.termsJson)?.mutationUid === options.mutationUid))
    if (!invalid) return
  }
  throw new ApiError(409, `Jenis karyawan tidak dapat diubah selama kontrak ${contracts[0].contractNumber} masih terbuka.`)
}

export async function resolveScheduledTrainingTransition(conn: PoolConnection, employeeId: number, startDate: string) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT sm.*,sm.uid mutationUid,DATE_FORMAT(sm.effective_from,'%Y-%m-%d') effectiveFrom,
            s.id siteId,s.code site,p.name position,et.code employeeType,
            e.current_site_id currentSiteId,currentType.code currentEmployeeType
       FROM scheduled_employee_mutations sm
       JOIN employees e ON e.id=sm.employee_id
       JOIN employee_types currentType ON currentType.id=e.employee_type_id
       JOIN employee_types et ON et.id=sm.target_employee_type_id
       JOIN sites s ON s.id=sm.target_site_id AND s.is_active=1
       LEFT JOIN positions p ON p.id=sm.target_position_id
      WHERE sm.employee_id=? AND sm.effective_from=? AND sm.status IN ('SCHEDULED','FAILED') FOR UPDATE`, [employeeId,startDate])
  const row = rows[0]
  if (rows.length !== 1 || row.currentEmployeeType !== 'TRAINING' || row.employeeType !== 'BORONGAN')
    throw new ApiError(409, 'Jadwalkan mutasi Training ke Borongan pada tanggal mulai PKWT terlebih dahulu.')
  if (Number(row.currentSiteId) !== Number(row.siteId))
    throw new ApiError(422, 'Transisi Training ke Borongan dengan PKWT terjadwal saat ini harus pada site yang sama.')
  const source = await trainingSource(conn,employeeId,startDate)
  const metadata: TrainingTransitionMetadata = {
    version:1, mutationUid:String(row.mutationUid),sourceContractUid:String(source.uid),
    effectiveFrom:startDate,baseHistoryId:Number(row.base_history_id),targetSiteId:Number(row.target_site_id),
    targetTypeId:Number(row.target_employee_type_id),targetPositionId:row.target_position_id == null ? null : Number(row.target_position_id),
    targetDepartmentId:row.target_department_id == null ? null : Number(row.target_department_id),
    targetWorkGroupId:row.target_work_group_id == null ? null : Number(row.target_work_group_id),
    targetProductionModuleSectionId:row.target_production_module_section_id == null ? null : Number(row.target_production_module_section_id),
  }
  return {...row,mutationUid:String(row.mutationUid),effectiveFrom:startDate,siteId:Number(row.siteId),site:String(row.site),
    position:row.position as string|null,employeeType:'BORONGAN' as const,
    sourceContractUid:String(source.uid),typeId:Number(row.target_employee_type_id),
    positionId:row.target_position_id,departmentId:row.target_department_id,workGroupId:row.target_work_group_id,
    productionModuleSectionId:row.target_production_module_section_id,
    termsJson:{scheduledTrainingTransition:metadata}}
}

export async function validateTransitionContract(conn: PoolConnection, contract: RowDataPacket, action: 'schedule'|'activate') {
  const meta = transitionMetadata(contract.terms_json ?? contract.termsJson)
  if (!meta) return undefined
  const start = String(contract.contractStartDate ?? contract.startDate)
  if (contract.contractType !== 'PKWT' || start !== meta.effectiveFrom)
    throw new ApiError(409, 'Periode atau jenis PKWT tidak sesuai dengan mutasi terkait.')
  const projection = await resolveScheduledTrainingTransition(conn,Number(contract.employee_id),start)
  const actual = projection.termsJson.scheduledTrainingTransition
  if ((Object.keys(actual) as Array<keyof TrainingTransitionMetadata>).some(key => actual[key] !== meta[key]))
    throw new ApiError(409, 'Jadwal mutasi atau kontrak Training sumber telah berubah. Siapkan ulang PKWT transisi.')
  await assertTypeChangeContractBoundary(conn,Number(contract.employee_id),'TRAINING','BORONGAN',start,
    {mutationUid:meta.mutationUid})
  const [others] = await conn.query<RowDataPacket[]>(
    `SELECT uid FROM employee_contracts WHERE employee_id=? AND id<>? AND status<>'CANCELLED'
      AND start_date<=COALESCE(?, '9999-12-31')
      AND COALESCE(CASE WHEN status='TERMINATED' THEN terminated_at ELSE end_date END,'9999-12-31')>=? FOR UPDATE`,
    [contract.employee_id,contract.id,contract.contractEndDate ?? contract.endDate ?? null,start])
  if (others[0]) throw new ApiError(409, 'Periode PKWT transisi bertumpang tindih dengan kontrak lain.')
  const [statusChanges] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM scheduled_employee_status_changes WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') FOR UPDATE`,[contract.employee_id])
  if (statusChanges[0]) throw new ApiError(409,'Karyawan masih memiliki status kerja terjadwal yang belum diselesaikan.')
  // Natural expiry only: no scheduled termination is inferred from an end date.
  if (addBusinessDays(String((await trainingSource(conn,Number(contract.employee_id),start)).endDate),1) !== start)
    throw new ApiError(409,'Tanggal akhir Training tidak sesuai jadwal transisi.')
  void action
  return projection
}
