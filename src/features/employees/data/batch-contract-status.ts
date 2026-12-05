import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { employeeKeys } from './queries'

export type BatchContractStatusItem = {
  contractUid: string
  action: 'RESIGN' | 'TERMINATE'
  effectiveDate: string
  reason: string
}
export type BatchContractStatusPreview = {
  canSubmit: boolean
  items: Array<
    BatchContractStatusItem & {
      valid: boolean
      error?: string
      mode: 'IMMEDIATE' | 'SCHEDULED'
    }
  >
}
export type BatchContractStatusResult = {
  processed: Array<
    Pick<
      BatchContractStatusItem,
      'contractUid' | 'action' | 'effectiveDate'
    > & {
      status: 'APPLIED' | 'SCHEDULED'
      scheduledUid?: string
    }
  >
}

export function usePreviewBatchContractStatus() {
  return useMutation({
    mutationFn: async (items: BatchContractStatusItem[]) =>
      (
        await apiClient.post<BatchContractStatusPreview>(
          '/employees/contracts/batch/status-change-preview',
          { items }
        )
      ).data,
  })
}
export function useApplyBatchContractStatus() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (items: BatchContractStatusItem[]) =>
      (
        await apiClient.post<BatchContractStatusResult>(
          '/employees/contracts/batch/status-change',
          { items }
        )
      ).data,
    onSuccess: () => client.invalidateQueries({ queryKey: employeeKeys.all }),
  })
}
