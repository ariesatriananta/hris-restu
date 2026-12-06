import { apiClient } from '@/lib/api-client'
import type {
  EmployeeRepository,
  EmployeeListParams,
  EmployeeIdCardListParams,
  EmployeeIdCardItem,
  EmployeeIdCardPrintData,
  EmployeeKpiSummary,
  Employee,
  EmployeeInput,
  EmploymentHistory,
  EmployeeContract,
  EmployeeDocument,
  EmployeeRecordListParams,
  ContractLifecycleAction,
  ContractConflictListParams,
  ContractConflictListResult,
  ContractKpiSummary,
  ContractBatchItem,
  ContractBatchResult,
  ScheduledEmployeeMutation,
  ScheduledEmployeeStatusChange,
  ScheduledStatusChangeAction,
  PaginatedResult,
  MutationInput,
  RegistrationCorrectionInput,
  BatchMutationItem,
  BatchMutationResult,
  EmployeeDeletionPreview,
  EmployeeDeletionResult,
  EmployeeOnboardingReadiness,
} from '../domain'

export async function rehireEmployee(
  sourceUid: string,
  input: EmployeeInput,
  confirmation: string,
  onPersisted?: (uid: string) => void
): Promise<Employee> {
  const { photo, ...employee } = input
  const { data } = await apiClient.post<{ uid: string }>(
    `/employees/${sourceUid}/rehire`,
    {
      employee: { ...employee, photoUid: photo?.uid || undefined },
      confirmation,
    }
  )
  // Remember the committed UID even if the follow-up read/upload fails.
  onPersisted?.(data.uid)
  return (await apiClient.get<Employee>(`/employees/${data.uid}`)).data
}

const params = (input: EmployeeListParams) => ({
  ...input,
  isPocokan: input.isPocokan?.join(','),
  productionModule: input.productionModule?.join(','),
  productionSection: input.productionSection?.join(','),
  site: Array.isArray(input.site)
    ? input.site.join(',')
    : input.site === 'ALL'
      ? undefined
      : input.site,
  employeeType: Array.isArray(input.employeeType)
    ? input.employeeType.join(',')
    : input.employeeType === 'ALL'
      ? undefined
      : input.employeeType,
  employeeStatus: Array.isArray(input.employeeStatus)
    ? input.employeeStatus.join(',')
    : input.employeeStatus === 'ALL'
      ? undefined
      : input.employeeStatus,
  query: input.query,
})
const idCardParams = (input: EmployeeIdCardListParams) => ({
  ...input,
  site: input.site?.join(','),
  employeeType: input.employeeType?.join(','),
  employeeStatus: input.employeeStatus?.join(','),
})
export const httpEmployeeRepository: EmployeeRepository = {
  async list(input, signal) {
    return (
      await apiClient.get<PaginatedResult<Employee>>('/employees', {
        params: params(input),
        signal,
      })
    ).data
  },
  async summary(input, signal) {
    return (
      await apiClient.get<EmployeeKpiSummary>('/employees/summary', {
        params: params(input),
        signal,
      })
    ).data
  },
  async listIdCards(input) {
    return (
      await apiClient.get<PaginatedResult<EmployeeIdCardItem>>(
        '/employees/id-cards',
        { params: idCardParams(input) }
      )
    ).data
  },
  async getIdCardPrintData(employeeUids) {
    return (
      await apiClient.post<EmployeeIdCardPrintData>(
        '/employees/id-cards/print-data',
        { employeeUids }
      )
    ).data
  },
  async getByUid(uid) {
    try {
      return (await apiClient.get<Employee>(`/employees/${uid}`)).data
    } catch (error) {
      if (
        (error as { response?: { status?: number } }).response?.status === 404
      )
        return null
      throw error
    }
  },
  async deletionPreview(uid) {
    return (
      await apiClient.get<EmployeeDeletionPreview>(
        `/employees/${uid}/deletion-preview`
      )
    ).data
  },
  async deletePermanently(uid, input) {
    return (
      await apiClient.delete<EmployeeDeletionResult>(`/employees/${uid}`, {
        data: input,
      })
    ).data
  },
  async save(input, uid, onPersisted) {
    const { photo, ...employee } = input
    const body = { ...employee, photoUid: photo?.uid || undefined }
    const response = uid
      ? await apiClient.patch(`/employees/${uid}`, body)
      : await apiClient.post<{ uid: string }>('/employees', body)
    onPersisted?.(uid ?? response.data.uid)
    return uid
      ? (await apiClient.get<Employee>(`/employees/${uid}`)).data
      : (await apiClient.get<Employee>(`/employees/${response.data.uid}`)).data
  },
  async histories(uid) {
    return (
      await apiClient.get<EmploymentHistory[]>(
        uid ? `/employees/${uid}/histories` : '/employees/histories'
      )
    ).data
  },
  async historyList(input) {
    return (
      await apiClient.get<PaginatedResult<EmploymentHistory>>(
        '/employees/histories',
        {
          params: recordParams(input),
        }
      )
    ).data
  },
  async applyMutation(uid, input) {
    const { productionModuleUid: _productionModuleUid, ...body } = input
    const response = await apiClient.post<{ uid: string }>(
      `/employees/${uid}/mutations`,
      body
    )
    return { uid: response.data.uid, employeeUid: uid, ...input }
  },
  async correctRegistration(uid, input) {
    const { productionModuleUid: _productionModuleUid, ...body } = input
    await apiClient.post(`/employees/${uid}/registration-correction`, body)
  },
  async contracts(uid) {
    return (
      await apiClient.get<EmployeeContract[]>(
        uid ? `/employees/${uid}/contracts` : '/employees/contracts'
      )
    ).data
  },
  async saveContract(input, uid) {
    const body = {
      contractType: input.contractType,
      startDate: input.startDate,
      endDate: input.endDate,
      signedDate: input.signedDate,
      issuedFileUid: input.issuedFile?.uid,
      notes: input.notes,
      renewalSourceContractUid: input.renewalSourceContractUid,
    }
    if (uid) {
      await apiClient.patch(`/employees/contracts/${uid}`, body)
      return { ...input, uid }
    }
    const response = await apiClient.post<{ uid: string }>(
      `/employees/${input.employeeUid}/contracts`,
      body
    )
    return { ...input, uid: response.data.uid }
  },
  async documents(uid) {
    return (
      await apiClient.get<EmployeeDocument[]>(
        uid ? `/employees/${uid}/documents` : '/employees/documents'
      )
    ).data
  },
  async saveDocument(input, uid, idempotencyKey) {
    const body = {
      ...input,
      fileUid: input.file?.uid,
      ...(!uid && { idempotencyKey: idempotencyKey ?? crypto.randomUUID() }),
    }
    if (uid) {
      await apiClient.patch(`/employees/documents/${uid}`, body)
      return { ...input, uid }
    }
    const response = await apiClient.post<{ uid: string }>(
      `/employees/${input.employeeUid}/documents`,
      body
    )
    return { ...input, uid: response.data.uid }
  },
  async reset() {
    throw new Error('Reset mock tidak tersedia pada API nyata.')
  },
}

const recordParams = (input: EmployeeRecordListParams) => ({
  ...input,
  site: input.site?.join(','),
  status: input.status?.join(','),
  changeType: input.changeType?.join(','),
  coverage: input.coverage?.join(','),
  action: input.action?.join(','),
  productionModule: input.productionModule?.join(','),
  productionSection: input.productionSection?.join(','),
})

export const listContracts = async (input: EmployeeRecordListParams) =>
  (
    await apiClient.get<PaginatedResult<EmployeeContract>>(
      '/employees/contracts',
      {
        params: recordParams(input),
      }
    )
  ).data

export const getContractKpiSummary = async (
  input: Pick<
    EmployeeRecordListParams,
    'site' | 'productionModule' | 'productionSection'
  >
) =>
  (
    await apiClient.get<ContractKpiSummary>('/employees/contracts/summary', {
      params: {
        site: input.site?.join(','),
        productionModule: input.productionModule?.join(','),
        productionSection: input.productionSection?.join(','),
      },
    })
  ).data

export const listDocuments = async (input: EmployeeRecordListParams) =>
  (
    await apiClient.get<PaginatedResult<EmployeeDocument>>(
      '/employees/documents',
      {
        params: recordParams(input),
      }
    )
  ).data

export const listContractConflicts = async (
  input: ContractConflictListParams
) =>
  (
    await apiClient.get<ContractConflictListResult>(
      '/employees/contracts/conflicts',
      { params: input }
    )
  ).data

export const getContract = async (uid: string) =>
  (await apiClient.get<EmployeeContract>(`/employees/contracts/${uid}`)).data

export const deleteContract = async (uid: string) => {
  await apiClient.delete(`/employees/contracts/${uid}`)
}

export const getDocument = async (uid: string) =>
  (await apiClient.get<EmployeeDocument>(`/employees/documents/${uid}`)).data
export const transitionContract = async (
  uid: string,
  action: ContractLifecycleAction,
  input: { effectiveDate?: string; reason?: string }
) =>
  (
    await apiClient.post<EmployeeContract>(
      `/employees/contracts/${uid}/${action}`,
      input
    )
  ).data

export const listScheduledMutations = async (input: EmployeeRecordListParams) =>
  (
    await apiClient.get<PaginatedResult<ScheduledEmployeeMutation>>(
      '/employees/scheduled-mutations',
      { params: recordParams(input) }
    )
  ).data

export const scheduledMutationsForEmployee = async (employeeUid: string) =>
  (
    await apiClient.get<ScheduledEmployeeMutation[]>(
      `/employees/${employeeUid}/scheduled-mutations`
    )
  ).data

export const scheduleMutation = async (
  employeeUid: string,
  input: MutationInput
) => {
  const { productionModuleUid: _productionModuleUid, ...body } = input
  return (
    await apiClient.post<{ uid: string }>(
      `/employees/${employeeUid}/scheduled-mutations`,
      body
    )
  ).data
}

export const applyBatchMutation = async (items: BatchMutationItem[]) =>
  (
    await apiClient.post<BatchMutationResult>('/employees/mutations/batch', {
      items: items.map(({ employeeUid, input }) => {
        const { productionModuleUid: _productionModuleUid, ...body } = input
        return { employeeUid, input: body }
      }),
    })
  ).data

export const previewMutationImport = async (
  input: import('../domain').MutationImportInput
) =>
  (
    await apiClient.post<import('../domain').MutationImportPreview>(
      '/employees/mutations/import/preview',
      input
    )
  ).data

export const importMutations = async (
  input: import('../domain').MutationImportInput
) =>
  (
    await apiClient.post<BatchMutationResult>(
      '/employees/mutations/import',
      input
    )
  ).data

export const correctRegistration = async (
  employeeUid: string,
  input: RegistrationCorrectionInput
) => httpEmployeeRepository.correctRegistration(employeeUid, input)

export const saveContractsBatch = async (items: ContractBatchItem[]) =>
  (
    await apiClient.post<ContractBatchResult>('/employees/contracts/batch', {
      items,
    })
  ).data

export const previewContractsBatchRenewal = async (
  sourceContractUids: string[]
) =>
  (
    await apiClient.post<import('../domain').ContractBatchRenewalPreview>(
      '/employees/contracts/batch/renewal-preview',
      { sourceContractUids }
    )
  ).data

export const renewContractsBatch = async (
  items: import('../domain').ContractBatchRenewalItem[]
) =>
  (
    await apiClient.post<import('../domain').ContractBatchRenewalResult>(
      '/employees/contracts/batch/renew',
      { items }
    )
  ).data

export const previewContractsBatchActivation = async (contractUids: string[]) =>
  (
    await apiClient.post<import('../domain').ContractBatchActivationPreview>(
      '/employees/contracts/batch/activation-preview',
      { contractUids }
    )
  ).data

export const activateContractsBatch = async (contractUids: string[]) =>
  (
    await apiClient.post<import('../domain').ContractBatchActivationResult>(
      '/employees/contracts/batch/activate',
      { contractUids }
    )
  ).data

export type EmployeeImportPreview = {
  rows: {
    rowNumber: number
    employeeNumber?: string
    fullName?: string
    employeeType?: string
    site?: string
    valid: boolean
    issues: string[]
  }[]
  total: number
  valid: number
  invalid: number
}

export const previewEmployeeImport = async (items: unknown[]) =>
  (
    await apiClient.post<EmployeeImportPreview>('/employees/import/preview', {
      items,
    })
  ).data

export const importEmployees = async (items: unknown[]) =>
  (
    await apiClient.post<{
      created: { uid: string; employeeNumber: string }[]
    }>('/employees/import', { items })
  ).data

export const getEmployeeOnboardingReadiness = async (signal?: AbortSignal) =>
  (
    await apiClient.get<EmployeeOnboardingReadiness>(
      '/employees/onboarding-readiness',
      { signal }
    )
  ).data

export const updateScheduledMutation = async (
  uid: string,
  input: MutationInput
) => {
  const { productionModuleUid: _productionModuleUid, ...body } = input
  await apiClient.patch(`/employees/scheduled-mutations/${uid}`, body)
}

export const cancelScheduledMutation = async (uid: string) => {
  await apiClient.post(`/employees/scheduled-mutations/${uid}/cancel`)
}

export const retryScheduledMutation = async (uid: string) =>
  (
    await apiClient.post<{ status: 'APPLIED' | 'FAILED' | 'SKIPPED' }>(
      `/employees/scheduled-mutations/${uid}/retry`
    )
  ).data

export const deleteEmploymentMutation = async (
  historyUid: string,
  input: { reason: string; confirmation: 'HAPUS' }
) =>
  (
    await apiClient.delete<{
      deleted: boolean
      restoredHistoryUid: string
      restoredShiftAssignments: number
      restoredJobAssignments: number
    }>(`/employees/histories/${historyUid}`, { data: input })
  ).data

export const listScheduledStatusChanges = async (
  input: EmployeeRecordListParams
) =>
  (
    await apiClient.get<PaginatedResult<ScheduledEmployeeStatusChange>>(
      '/employees/scheduled-status-changes',
      { params: recordParams(input) }
    )
  ).data

export const scheduleStatusChange = async (
  contractUid: string,
  input: {
    action: ScheduledStatusChangeAction
    effectiveDate: string
    reason: string
  }
) =>
  (
    await apiClient.post<{ uid: string }>(
      `/employees/contracts/${contractUid}/scheduled-status-changes`,
      input
    )
  ).data

export const updateScheduledStatusChange = async (
  uid: string,
  input: {
    action: ScheduledStatusChangeAction
    effectiveDate: string
    reason: string
  }
) => {
  await apiClient.patch(`/employees/scheduled-status-changes/${uid}`, input)
}

export const cancelScheduledStatusChange = async (uid: string) => {
  await apiClient.post(`/employees/scheduled-status-changes/${uid}/cancel`)
}
