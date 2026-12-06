import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import type {
  EmployeeContract,
  EmployeeDocument,
  EmployeeInput,
  EmployeeListParams,
  EmployeeKpiSummary,
  EmployeeIdCardListParams,
  EmployeeRecordListParams,
  LookupOption,
  ProductionModuleLookup,
  ProductionModuleSectionLookup,
  MutationInput,
  RegistrationCorrectionInput,
  BatchMutationItem,
  ContractLifecycleAction,
  ContractBatchItem,
  ContractBatchRenewalItem,
  ContractKpiSummary,
  ContractConflictListParams,
  ScheduledStatusChangeAction,
  EmployeeDeletionResult,
  EmployeeBatchDeletionFilters,
  EmployeeBatchDeletionPreview,
  EmployeeBatchDeletionInput,
  EmployeeBatchDeletionResult,
  EmployeeOnboardingReadiness,
} from '../domain'
import {
  httpEmployeeRepository,
  rehireEmployee,
  getContract,
  deleteContract,
  getDocument,
  transitionContract,
  listContracts,
  getContractKpiSummary,
  saveContractsBatch,
  previewContractsBatchRenewal,
  renewContractsBatch,
  previewContractsBatchActivation,
  activateContractsBatch,
  listContractConflicts,
  listDocuments,
  listScheduledMutations,
  scheduledMutationsForEmployee,
  scheduleMutation,
  correctRegistration,
  applyBatchMutation,
  previewMutationImport,
  importMutations,
  updateScheduledMutation,
  cancelScheduledMutation,
  retryScheduledMutation,
  deleteEmploymentMutation,
  listScheduledStatusChanges,
  scheduleStatusChange,
  updateScheduledStatusChange,
  cancelScheduledStatusChange,
  getEmployeeOnboardingReadiness,
} from './http-employee-repository'

export const employeeKeys = {
  all: ['employees'] as const,
  list: (params: EmployeeListParams) =>
    [...employeeKeys.all, 'list', params] as const,
  summary: (params: Pick<EmployeeListParams, 'site' | 'employeeType'>) =>
    [...employeeKeys.all, 'summary', params] as const,
  detail: (uid: string) => [...employeeKeys.all, 'detail', uid] as const,
  deletionPreview: (uid: string) =>
    [...employeeKeys.detail(uid), 'deletion-preview'] as const,
  idCards: (params: EmployeeIdCardListParams) =>
    [...employeeKeys.all, 'id-cards', params] as const,
  histories: (uid?: string) =>
    [...employeeKeys.all, 'histories', uid ?? 'all'] as const,
  historyList: (params: EmployeeRecordListParams) =>
    [...employeeKeys.all, 'history-list', params] as const,
  contracts: (uid?: string) =>
    [...employeeKeys.all, 'contracts', uid ?? 'all'] as const,
  documents: (uid?: string) =>
    [...employeeKeys.all, 'documents', uid ?? 'all'] as const,
  lookups: () => [...employeeKeys.all, 'lookups'] as const,
  contractList: (params: EmployeeRecordListParams) =>
    [...employeeKeys.all, 'contract-list', params] as const,
  contractKpiSummary: (
    params: Pick<
      EmployeeRecordListParams,
      'site' | 'productionModule' | 'productionSection'
    >
  ) => [...employeeKeys.all, 'contract-kpi-summary', params] as const,
  documentList: (params: EmployeeRecordListParams) =>
    [...employeeKeys.all, 'document-list', params] as const,
  contract: (uid: string) => [...employeeKeys.all, 'contract', uid] as const,
  contractConflicts: (params: ContractConflictListParams) =>
    [...employeeKeys.all, 'contract-conflicts', params] as const,
  document: (uid: string) => [...employeeKeys.all, 'document', uid] as const,
  scheduledMutationList: (params: EmployeeRecordListParams) =>
    [...employeeKeys.all, 'scheduled-mutation-list', params] as const,
  scheduledMutations: (employeeUid: string) =>
    [...employeeKeys.all, 'scheduled-mutations', employeeUid] as const,
  scheduledStatusChangeList: (params: EmployeeRecordListParams) =>
    [...employeeKeys.all, 'scheduled-status-change-list', params] as const,
  onboardingReadiness: () =>
    [...employeeKeys.all, 'onboarding-readiness'] as const,
  contractBatchActivationPreview: (contractUids: string[]) =>
    [
      ...employeeKeys.all,
      'contract-batch-activation-preview',
      contractUids,
    ] as const,
}
export type EmployeeLookups = {
  sites: LookupOption[]
  departments: LookupOption[]
  positions: LookupOption[]
  workGroups: LookupOption[]
  productionModules: ProductionModuleLookup[]
  productionModuleSections: ProductionModuleSectionLookup[]
  contractTypes: LookupOption[]
}
export const useEmployeeLookups = (enabled = true) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.lookups(),
      queryFn: async (): Promise<EmployeeLookups> =>
        (await apiClient.get<EmployeeLookups>('/employees/lookups')).data,
      staleTime: 5 * 60 * 1000,
      enabled,
    })
  )
export const useEmployeeList = (
  params: EmployeeListParams,
  options?: { keepPreviousData?: boolean }
) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.list(params),
      queryFn: ({ signal }) => httpEmployeeRepository.list(params, signal),
      staleTime: 30_000,
      placeholderData: options?.keepPreviousData ? keepPreviousData : undefined,
    })
  )
export const useEmployeeKpiSummary = (
  params: Pick<EmployeeListParams, 'site' | 'employeeType'>
) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.summary(params),
      queryFn: ({ signal }): Promise<EmployeeKpiSummary> =>
        httpEmployeeRepository.summary(params, signal),
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    })
  )

export const useEmployeeOnboardingReadiness = () =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.onboardingReadiness(),
      queryFn: ({ signal }): Promise<EmployeeOnboardingReadiness> =>
        getEmployeeOnboardingReadiness(signal),
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    })
  )
export const useEmployee = (uid: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.detail(uid),
      queryFn: () => httpEmployeeRepository.getByUid(uid),
      enabled: Boolean(uid),
    })
  )
export const useEmployeeDeletionPreview = (uid: string, enabled = true) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.deletionPreview(uid),
      queryFn: () => httpEmployeeRepository.deletionPreview(uid),
      enabled: Boolean(uid) && enabled,
    })
  )
export const useEmployeeIdCards = (params: EmployeeIdCardListParams) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.idCards(params),
      queryFn: () => httpEmployeeRepository.listIdCards(params),
      placeholderData: keepPreviousData,
    })
  )
export const useEmployeeIdCardPrintData = () =>
  useMutation({
    mutationFn: (employeeUids: string[]) =>
      httpEmployeeRepository.getIdCardPrintData(employeeUids),
  })
export const useHistories = (uid?: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.histories(uid),
      queryFn: () => httpEmployeeRepository.histories(uid),
    })
  )
export const useHistoryList = (
  params: EmployeeRecordListParams,
  options?: { keepPreviousData?: boolean }
) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.historyList(params),
      queryFn: () => httpEmployeeRepository.historyList(params),
      placeholderData: options?.keepPreviousData ? keepPreviousData : undefined,
    })
  )
export const useContracts = (uid?: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.contracts(uid),
      queryFn: () => httpEmployeeRepository.contracts(uid),
      enabled: Boolean(uid),
    })
  )
export const useDocuments = (uid?: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.documents(uid),
      queryFn: () => httpEmployeeRepository.documents(uid!),
      enabled: Boolean(uid),
    })
  )
export const useContractList = (params: EmployeeRecordListParams) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.contractList(params),
      queryFn: () => listContracts(params),
    })
  )
export const useContractKpiSummary = (
  params: Pick<
    EmployeeRecordListParams,
    'site' | 'productionModule' | 'productionSection'
  >
) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.contractKpiSummary(params),
      queryFn: (): Promise<ContractKpiSummary> => getContractKpiSummary(params),
      staleTime: 30 * 1000,
    })
  )
export const useContractConflicts = (params: ContractConflictListParams) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.contractConflicts(params),
      queryFn: () => listContractConflicts(params),
      placeholderData: keepPreviousData,
      staleTime: 30 * 1000,
    })
  )
export const useDocumentList = (params: EmployeeRecordListParams) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.documentList(params),
      queryFn: () => listDocuments(params),
    })
  )
export const useContract = (uid: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.contract(uid),
      queryFn: () => getContract(uid),
      enabled: Boolean(uid),
    })
  )
export function useDeleteContract() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (uid: string) => deleteContract(uid),
    onSuccess: () => invalidate(queryClient),
  })
}
export const useDocument = (uid: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.document(uid),
      queryFn: () => getDocument(uid),
      enabled: Boolean(uid),
    })
  )
export const useScheduledMutationList = (params: EmployeeRecordListParams) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.scheduledMutationList(params),
      queryFn: () => listScheduledMutations(params),
      placeholderData: keepPreviousData,
    })
  )
export const useScheduledMutations = (employeeUid: string) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.scheduledMutations(employeeUid),
      queryFn: () => scheduledMutationsForEmployee(employeeUid),
      enabled: Boolean(employeeUid),
    })
  )
export const useScheduledStatusChangeList = (
  params: EmployeeRecordListParams
) =>
  useQuery(
    queryOptions({
      queryKey: employeeKeys.scheduledStatusChangeList(params),
      queryFn: () => listScheduledStatusChanges(params),
      placeholderData: keepPreviousData,
    })
  )
function invalidate(queryClient: ReturnType<typeof useQueryClient>) {
  return queryClient.invalidateQueries({
    queryKey: employeeKeys.all,
    // Reference lookups do not change when employees/contracts are saved.
    predicate: (query) => query.queryKey[1] !== 'lookups',
  })
}
export function useSaveEmployee() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      input,
      uid,
      onPersisted,
    }: {
      input: EmployeeInput
      uid?: string
      onPersisted?: (uid: string) => void
    }) => httpEmployeeRepository.save(input, uid, onPersisted),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useRehireEmployee() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      sourceUid,
      input,
      confirmation,
      onPersisted,
    }: {
      sourceUid: string
      input: EmployeeInput
      confirmation: string
      onPersisted?: (uid: string) => void
    }) => rehireEmployee(sourceUid, input, confirmation, onPersisted),
    onSettled: () => invalidate(queryClient),
  })
}
export function useDeleteEmployeePermanently() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      employeeUid,
      confirmation,
      reason,
    }: {
      employeeUid: string
      confirmation: string
      reason: string
    }): Promise<EmployeeDeletionResult> =>
      httpEmployeeRepository.deletePermanently(employeeUid, {
        confirmation,
        reason,
      }),
    onSuccess: () => invalidate(queryClient),
  })
}
export function usePreviewEmployeeBatchDelete() {
  return useMutation({
    mutationFn: async (input: EmployeeBatchDeletionFilters) =>
      (
        await apiClient.post<EmployeeBatchDeletionPreview>(
          '/employees/batch-delete/preview',
          input
        )
      ).data,
  })
}
export function useDeleteEmployeeBatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: EmployeeBatchDeletionInput) =>
      (
        await apiClient.post<EmployeeBatchDeletionResult>(
          '/employees/batch-delete',
          input
        )
      ).data,
    onSuccess: () => invalidate(queryClient),
  })
}
export function useApplyMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      employeeUid,
      input,
    }: {
      employeeUid: string
      input: MutationInput
    }) => httpEmployeeRepository.applyMutation(employeeUid, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useCorrectRegistration() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      employeeUid,
      input,
    }: {
      employeeUid: string
      input: RegistrationCorrectionInput
    }) => correctRegistration(employeeUid, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useScheduleMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      employeeUid,
      input,
    }: {
      employeeUid: string
      input: MutationInput
    }) => scheduleMutation(employeeUid, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useApplyBatchMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (items: BatchMutationItem[]) => applyBatchMutation(items),
    onSuccess: () => invalidate(queryClient),
  })
}
export function usePreviewMutationImport() {
  return useMutation({ mutationFn: previewMutationImport })
}
export function useImportMutations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: importMutations,
    onSuccess: () => invalidate(queryClient),
  })
}
export function useSaveContractsBatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (items: ContractBatchItem[]) => saveContractsBatch(items),
    onSuccess: () => invalidate(queryClient),
  })
}
export function usePreviewContractsBatchRenewal() {
  return useMutation({
    mutationFn: (sourceContractUids: string[]) =>
      previewContractsBatchRenewal(sourceContractUids),
  })
}
export function useRenewContractsBatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (items: ContractBatchRenewalItem[]) =>
      renewContractsBatch(items),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useContractsBatchActivationPreview(
  contractUids: string[],
  enabled = true
) {
  return useQuery(
    queryOptions({
      queryKey: employeeKeys.contractBatchActivationPreview(contractUids),
      queryFn: () => previewContractsBatchActivation(contractUids),
      enabled: enabled && contractUids.length > 0,
      retry: 1,
      staleTime: 0,
    })
  )
}
export function useActivateContractsBatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (contractUids: string[]) =>
      activateContractsBatch(contractUids),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useUpdateScheduledMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ uid, input }: { uid: string; input: MutationInput }) =>
      updateScheduledMutation(uid, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useCancelScheduledMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (uid: string) => cancelScheduledMutation(uid),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useRetryScheduledMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (uid: string) => retryScheduledMutation(uid),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useDeleteEmploymentMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      historyUid,
      reason,
    }: {
      historyUid: string
      reason: string
    }) =>
      deleteEmploymentMutation(historyUid, {
        reason,
        confirmation: 'HAPUS',
      }),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useScheduleStatusChange() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      contractUid,
      input,
    }: {
      contractUid: string
      input: {
        action: ScheduledStatusChangeAction
        effectiveDate: string
        reason: string
      }
    }) => scheduleStatusChange(contractUid, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useUpdateScheduledStatusChange() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      uid,
      input,
    }: {
      uid: string
      input: {
        action: ScheduledStatusChangeAction
        effectiveDate: string
        reason: string
      }
    }) => updateScheduledStatusChange(uid, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useCancelScheduledStatusChange() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (uid: string) => cancelScheduledStatusChange(uid),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useSaveContract() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      input,
      uid,
    }: {
      input: Omit<EmployeeContract, 'uid'>
      uid?: string
    }) => httpEmployeeRepository.saveContract(input, uid),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useTransitionContract() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      uid,
      action,
      input,
    }: {
      uid: string
      action: ContractLifecycleAction
      input: { effectiveDate?: string; reason?: string }
    }) => transitionContract(uid, action, input),
    onSuccess: () => invalidate(queryClient),
  })
}
export function useSaveDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      input,
      uid,
      idempotencyKey,
    }: {
      input: Omit<EmployeeDocument, 'uid'>
      uid?: string
      idempotencyKey?: string
    }) => httpEmployeeRepository.saveDocument(input, uid, idempotencyKey),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: employeeKeys.all,
        predicate: (query) =>
          [
            'document',
            'documents',
            'document-list',
            'detail',
            'list',
            'id-cards',
          ].includes(String(query.queryKey[1])),
      }),
  })
}
