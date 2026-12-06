import type { EducationLevel } from './education-level'

export type SiteCode = 'JEPARA' | 'SEMARANG' | 'KLATEN'
export type EmployeeTypeCode = 'BORONGAN' | 'HARIAN' | 'BULANAN' | 'TRAINING'
export type EmployeeStatusCode = 'ACTIVE' | 'LEAVE' | 'RESIGNED' | 'INACTIVE'
export type EmploymentChangeType =
  | 'INITIAL'
  | 'TRANSFER'
  | 'PROMOTION'
  | 'DEMOTION'
  | 'STATUS_CHANGE'
  | 'TYPE_CHANGE'
  | 'DEPARTMENT_CHANGE'
  | 'GROUP_CHANGE'
  | 'PRODUCTION_ASSIGNMENT_CHANGE'
  | 'OTHER'
export type MutationChangeType = Exclude<
  EmploymentChangeType,
  'INITIAL' | 'STATUS_CHANGE'
>
export type ContractStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'ACTIVE'
  | 'EXPIRED'
  | 'TERMINATED'
  | 'CANCELLED'
  | 'MISSING'
export type DocumentStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'ARCHIVED'
export type ScheduledMutationStatus =
  | 'SCHEDULED'
  | 'APPLIED'
  | 'FAILED'
  | 'CANCELLED'

export interface LookupOption {
  uid: string
  code: string
  name: string
  siteCode?: SiteCode
  employeeNumberPrefix?: string
}
export interface ProductionModuleLookup extends LookupOption {
  siteCode: SiteCode
}
export interface ProductionModuleSectionLookup {
  uid: string
  moduleUid: string
  sectionUid: string
  sectionCode: string
  sectionName: string
  siteCode: SiteCode
  isActive?: boolean
}
export interface MockFileAttachment {
  uid: string
  originalName: string
  mimeType: string
  sizeBytes: number
  extension?: string
  temporaryUrl?: string
  url?: string
}
export interface Employee {
  assistance?: {
    uid: string
    hostSite: string
    effectiveFrom: string
    effectiveTo: string | null
  } | null
  previousEmployeeUid?: string | null
  previousEmployeeNumber?: string | null
  nextEmployeeUid?: string | null
  nextEmployeeNumber?: string | null
  contractSummary?: {
    uid: string
    contractNumber: string
    contractType: string
    startDate: string
    endDate?: string | null
  }
  uid: string
  employeeNumber: string
  barcode: string
  fullName: string
  nickname?: string
  isPocokan?: boolean
  originFactory?: string | null
  employeeType: EmployeeTypeCode
  employeeStatus: EmployeeStatusCode
  site: SiteCode
  department?: string
  position?: string
  workGroup?: string
  productionModuleSectionUid?: string
  productionModuleUid?: string
  productionModuleCode?: string
  productionModule?: string
  productionSectionUid?: string
  productionSectionCode?: string
  productionSection?: string
  joinDate: string | null
  joinDateTraining?: string
  joinDateBorong?: string
  permanentDate?: string
  resignDate?: string
  resignReason?: string
  gender: 'LAKI-LAKI' | 'PEREMPUAN' | 'MALE' | 'FEMALE'
  birthPlace?: string
  birthDate?: string
  maritalStatus?:
    | 'BELUM_KAWIN'
    | 'KAWIN'
    | 'CERAI_HIDUP'
    | 'CERAI_MATI'
    | 'SINGLE'
    | 'MARRIED'
    | 'DIVORCED'
    | 'WIDOWED'
  religion?: string
  educationLevel?: EducationLevel
  address?: string
  rtrw?: string
  kelurahan?: string
  kecamatan?: string
  city?: string
  province?: string
  postalCode?: string
  phone?: string
  email?: string
  emergencyContactName?: string
  emergencyContactPhone?: string
  emergencyContactRelation?: string
  nationalIdNumber?: string
  familyCardNumber?: string
  taxNumber?: string
  bankName?: string
  bankAccountNumber?: string
  bankAccountName?: string
  bpjsHealthNumber?: string
  bpjsEmploymentNumber?: string
  photo?: MockFileAttachment
  notes?: string
  terminatedAt?: string
  terminationReason?: string
  canCorrectRegistration?: boolean
}

export interface EmployeeDeletionDependency {
  key: string
  label: string
  count: number
  action: 'DELETE' | 'UNLINK'
}

export interface EmployeeDeletionPreview {
  employee: Pick<Employee, 'uid' | 'employeeNumber' | 'fullName' | 'site'>
  canDelete: boolean
  blockers: string[]
  dependencies: EmployeeDeletionDependency[]
  totalAffectedRecords: number
}

export interface EmployeeDeletionResult {
  deleted: true
  employeeUid: string
  employeeNumber: string
  deletedRecords: number
  unlinkedRecords: number
}
export interface EmployeeBatchDeletionFilters {
  site: SiteCode | 'ALL'
  employeeType: EmployeeTypeCode | 'ALL'
  employeeStatus: EmployeeStatusCode | 'ALL'
  search?: string
  page: number
  pageSize: number
}
export interface EmployeeBatchDeletionPreview {
  rows: EmployeeDeletionPreview[]
  total: number
  page: number
  pageSize: number
}
export interface EmployeeBatchDeletionInput {
  employeeUids: string[]
  reason: string
  confirmation: 'HAPUS'
}
export interface EmployeeBatchDeletionResult {
  deletedEmployees: number
  deletedRecords: number
  unlinkedRecords: number
}
export type ContractLifecycleAction =
  | 'schedule'
  | 'activate'
  | 'terminate'
  | 'resign'
  | 'cancel'
  | 'cancel_activation'
  | 'close_expired_terminate'
  | 'close_expired_resign'
  | 'resolve_active_conflict'
export interface EmploymentHistory {
  uid: string
  employeeUid: string
  employeeName?: string
  employeeNumber?: string
  site: SiteCode
  department?: string
  position?: string
  workGroup?: string
  productionModuleUid?: string
  productionModule?: string
  productionSectionUid?: string
  productionSection?: string
  employeeType: EmployeeTypeCode
  employeeStatus: EmployeeStatusCode
  effectiveFrom: string
  effectiveTo?: string
  changeType: EmploymentChangeType
  referenceNumber?: string
  reason?: string
  notes?: string
  canDelete?: boolean | number
}
export interface EmployeeContract {
  uid: string
  employeeUid: string
  contractNumber: string
  contractType: string
  sequenceNumber: number
  startDate: string
  endDate?: string
  signedDate?: string
  status: ContractStatus
  terminatedAt?: string
  terminationReason?: string
  positionNameSnapshot?: string
  siteNameSnapshot?: string
  productionModule?: string
  productionSection?: string
  salaryOrRateNotes?: string
  notes?: string
  renewalSourceContractUid?: string
  issuedFile?: MockFileAttachment
  employeeName?: string
  site?: SiteCode
  employeeType?: EmployeeTypeCode
  employeeStatus?: EmployeeStatusCode
  isLatestForEmployee?: boolean
  activeValidContractCount?: number
  isMissingContract?: boolean
  isCoverageIssue?: boolean
  isExpiringWithin7Days?: boolean
  isExpiringWithin14Days?: boolean
  isExpiredWithin14Days?: boolean
  isExpiredWithin30Days?: boolean
  isExpiredWithin60Days?: boolean
  lifecycleEvents?: ContractLifecycleEvent[]
  correctionHistory?: ContractCorrectionHistory[]
}
export interface ContractLifecycleEvent {
  uid: string
  fromStatus?: ContractStatus
  toStatus: ContractStatus
  effectiveDate: string
  reason?: string
  source: 'MANUAL' | 'CRON'
  actorName: string
  createdAt: string
}
export interface ContractCorrectionHistory {
  uid: string
  action: string
  description: string
  reason?: string
  beforeData?: Record<string, unknown>
  afterData?: Record<string, unknown>
  actorName: string
  occurredAt: string
}
export interface ContractKpiSummary {
  activeValid: number
  expiringWithin7Days: number
  activeWithoutValidContract: number
  drafts: number
  scheduled: number
  totalContracts: number
}
export interface EmployeeKpiSummary {
  totalEmployees: number
  activeEmployees: number
  inactiveEmployees: number
  resignedEmployees: number
  activeTrainingEmployees: number
  incompletePlacementEmployees: number
}

export type EmployeeOnboardingStage =
  | 'NEEDS_CONTRACT'
  | 'NEEDS_ACTIVATION'
  | 'NEEDS_SHIFT'
  | 'NEEDS_PRODUCTION_ASSIGNMENT'
  | 'MISSING_PRODUCTION_RATE'
  | 'PRODUCTION_ASSIGNMENT_CONFLICT'
  | 'WAITING_START'

export interface EmployeeOnboardingReadinessItem {
  employeeUid: string
  employeeNumber: string
  fullName: string
  site: SiteCode
  employeeType: EmployeeTypeCode
  stage: EmployeeOnboardingStage
  contractUid?: string
  contractNumber?: string
  contractStartDate?: string
  previousContractEndDate?: string
  productionAssignmentEligibleFrom?: string
  productionAssignmentEligibleTo?: string
  productionSectionUid?: string
  productionSectionCode?: string
  productionSectionName?: string
  primaryJobUid?: string
  primaryJobCode?: string
  primaryJobName?: string
  canContinue: boolean
}

export interface EmployeeOnboardingReadiness {
  items: EmployeeOnboardingReadinessItem[]
  total: number
  counts: {
    needsContract: number
    needsActivation: number
    needsShift: number
    needsProductionAssignment: number
    missingProductionRate: number
    productionAssignmentConflict: number
    waitingStart: number
  }
}
export interface EmployeeDocument {
  uid: string
  employeeUid: string
  documentType: string
  documentNumber?: string
  name: string
  issuedDate?: string
  expiryDate?: string
  status: DocumentStatus
  notes?: string
  file?: MockFileAttachment
  externalUrl?: string
  externalPreviewUrl?: string
  employeeName?: string
  site?: SiteCode
}
export interface EmployeeInput extends Omit<
  Employee,
  | 'contractSummary'
  | 'uid'
  | 'photo'
  | 'employeeNumber'
  | 'barcode'
  | 'productionModuleUid'
  | 'productionModuleCode'
  | 'productionModule'
  | 'productionSectionUid'
  | 'productionSectionCode'
  | 'productionSection'
> {
  photo?: MockFileAttachment
  joinDate: string
  productionModuleSectionUid?: string
  educationLevel: EducationLevel
}
export interface MutationInput {
  site: SiteCode
  department?: string
  position?: string
  workGroup?: string
  productionModuleUid?: string
  productionModuleSectionUid?: string
  employeeType: EmployeeTypeCode
  effectiveFrom: string
  changeType: MutationChangeType
  referenceNumber?: string
  reason?: string
  notes?: string
}
export interface RegistrationCorrectionInput {
  site: SiteCode
  joinDate: string
  department?: string
  position?: string
  workGroup?: string
  productionModuleUid?: string
  productionModuleSectionUid?: string
  employeeType: EmployeeTypeCode
  reason: string
}
export interface BatchMutationItem {
  employeeUid: string
  input: MutationInput
}
export interface BatchMutationResult {
  applied: number
  scheduled: number
}
export interface MutationImportItem {
  employeeNumber: string
  employeeName?: string
  targetSite: SiteCode | string
  targetDepartmentCode?: string
  targetProductionModuleCode: string
  targetProductionSectionCode: string
  effectiveFrom: string
}
export interface MutationImportPreview {
  rows: {
    rowNumber: number
    employeeNumber?: string
    employeeName?: string
    sourceSite?: SiteCode
    targetSite?: SiteCode
    effectiveFrom?: string
    valid: boolean
    issues: string[]
  }[]
  total: number
  valid: number
  invalid: number
}
export interface MutationImportInput {
  mutationType: 'SITE_MUTATION'
  reason: string
  items: MutationImportItem[]
}
export interface ContractBatchItem {
  employeeUid: string
  input: {
    contractType: string
    startDate: string
    endDate?: string
    notes?: string
  }
}
export interface ContractBatchResult {
  created: { uid: string; employeeUid: string; contractNumber: string }[]
}
export interface ContractBatchRenewalPreviewItem {
  sourceContractUid: string
  sourceContractNumber?: string
  employeeUid?: string
  employeeNumber?: string
  employeeName?: string
  employeeType?: EmployeeTypeCode
  employeeStatus?: EmployeeStatusCode
  site?: SiteCode
  position?: string
  contractType?: string
  sourceStartDate?: string
  sourceEndDate?: string
  proposed?: {
    contractType: string
    startDate: string
    endDate?: string
    notes?: string
  }
  valid: boolean
  issues: string[]
}
export interface ContractBatchRenewalPreview {
  canCreate: boolean
  total: number
  ready: number
  blocked: number
  items: ContractBatchRenewalPreviewItem[]
  blockers: string[]
}
export interface ContractBatchRenewalItem {
  sourceContractUid: string
  input: {
    contractType: string
    startDate: string
    endDate?: string
    notes?: string
  }
}
export interface ContractBatchRenewalResult {
  created: {
    uid: string
    employeeUid: string
    contractNumber: string
    sourceContractUid: string
  }[]
}
export interface ContractBatchActivationPreview {
  canActivate: boolean
  total: number
  ready: number
  scheduled: number
  blockers: string[]
  items: {
    uid: string
    employeeUid: string
    employeeName: string
    contractNumber: string
    action: 'ACTIVATE' | 'SCHEDULE' | 'BLOCKED'
    reason?: string
  }[]
}
export interface ContractBatchActivationResult {
  activated: { uid: string; employeeUid: string; contractNumber: string }[]
  scheduled: { uid: string; employeeUid: string; contractNumber: string }[]
}
export interface ScheduledEmployeeMutation {
  uid: string
  employeeUid: string
  employeeName: string
  employeeNumber: string
  sourceSite: SiteCode
  sourceEmployeeType?: EmployeeTypeCode
  site: SiteCode
  department?: string
  position?: string
  workGroup?: string
  employeeType: EmployeeTypeCode
  productionModuleSectionUid?: string
  productionModuleUid?: string
  productionModule?: string
  productionSectionUid?: string
  productionSection?: string
  effectiveFrom: string
  changeType: MutationChangeType
  referenceNumber?: string
  reason?: string
  notes?: string
  status: ScheduledMutationStatus
  failureReason?: string
  appliedAt?: string
}
export type ScheduledStatusChangeAction = 'TERMINATE' | 'RESIGN'
export type ScheduledStatusChangeStatus =
  | 'SCHEDULED'
  | 'APPLIED'
  | 'FAILED'
  | 'CANCELLED'
export interface ScheduledEmployeeStatusChange {
  uid: string
  employeeUid: string
  employeeName: string
  employeeNumber: string
  site: SiteCode
  contractUid?: string
  contractNumber?: string
  action: ScheduledStatusChangeAction
  effectiveDate: string
  reason: string
  status: ScheduledStatusChangeStatus
  failureReason?: string
  appliedAt?: string
}
export interface EmployeeListParams {
  isPocokan?: ('true' | 'false')[]
  query?: string
  site?: SiteCode | SiteCode[] | 'ALL'
  employeeType?: EmployeeTypeCode | EmployeeTypeCode[] | 'ALL'
  employeeStatus?: EmployeeStatusCode | EmployeeStatusCode[] | 'ALL'
  productionModule?: string[]
  productionSection?: string[]
  page?: number
  pageSize?: number
}
export interface EmployeeIdCardItem {
  uid: string
  employeeNumber: string
  fullName: string
  employeeType: EmployeeTypeCode
  employeeStatus: EmployeeStatusCode
  site: SiteCode
  position?: string | null
  productionModule?: string | null
  productionSection?: string | null
  photo?: {
    uid: string
    url: string
  } | null
  machineReadable: {
    version: 1
    barcodePayload: string
    qrPayload: string
  }
}
export interface EmployeeIdCardListParams {
  query?: string
  site?: SiteCode[]
  employeeType?: EmployeeTypeCode[]
  employeeStatus?: EmployeeStatusCode[]
  page: number
  pageSize: number
}
export interface EmployeeIdCardPrintData {
  generatedAt: string
  items: EmployeeIdCardItem[]
}
export interface EmployeeRecordListParams {
  query?: string
  site?: SiteCode[]
  status?: string[]
  changeType?: string[]
  coverage?: string[]
  action?: string[]
  productionModule?: string[]
  productionSection?: string[]
  page?: number
  pageSize?: number
}
export interface ContractLifecycleConflict {
  employeeUid: string
  employeeNumber: string
  fullName: string
  site: SiteCode
  code:
    | 'MULTIPLE_ACTIVE_CONTRACTS'
    | 'TERMINAL_STATUS_WITH_ACTIVE_CONTRACT'
    | 'ACTIVE_WITHOUT_CONTRACT_COVERAGE'
    | 'ONBOARDING_WITHOUT_CONTRACT'
    | (string & {})
  severity: 'danger' | 'warning'
  reason: string
  contractNumbers: string[]
}
export interface ContractConflictListParams {
  page: number
  pageSize: number
}
export interface ContractConflictListResult extends PaginatedResult<ContractLifecycleConflict> {
  hasMore: boolean
}
export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}
export interface EmployeeRepository {
  list(
    params: EmployeeListParams,
    signal?: AbortSignal
  ): Promise<PaginatedResult<Employee>>
  summary(
    params: Pick<EmployeeListParams, 'site' | 'employeeType'>,
    signal?: AbortSignal
  ): Promise<EmployeeKpiSummary>
  listIdCards(
    params: EmployeeIdCardListParams
  ): Promise<PaginatedResult<EmployeeIdCardItem>>
  getIdCardPrintData(employeeUids: string[]): Promise<EmployeeIdCardPrintData>
  getByUid(uid: string): Promise<Employee | null>
  deletionPreview(uid: string): Promise<EmployeeDeletionPreview>
  deletePermanently(
    uid: string,
    input: { confirmation: string; reason: string }
  ): Promise<EmployeeDeletionResult>
  save(
    input: EmployeeInput,
    uid?: string,
    onPersisted?: (uid: string) => void
  ): Promise<Employee>
  histories(employeeUid?: string): Promise<EmploymentHistory[]>
  historyList(
    params: EmployeeRecordListParams
  ): Promise<PaginatedResult<EmploymentHistory>>
  applyMutation(
    employeeUid: string,
    input: MutationInput
  ): Promise<{ uid: string }>
  correctRegistration(
    employeeUid: string,
    input: RegistrationCorrectionInput
  ): Promise<void>
  contracts(employeeUid?: string): Promise<EmployeeContract[]>
  saveContract(
    input: Omit<EmployeeContract, 'uid'>,
    uid?: string
  ): Promise<EmployeeContract>
  documents(employeeUid?: string): Promise<EmployeeDocument[]>
  saveDocument(
    input: Omit<EmployeeDocument, 'uid'>,
    uid?: string,
    idempotencyKey?: string
  ): Promise<EmployeeDocument>
  reset(): Promise<void>
}
