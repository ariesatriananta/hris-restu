import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import type {
  ShiftAssignmentBatchInput,
  ShiftAssignmentCandidateListParams,
  ShiftAssignmentListParams,
  ShiftInput,
  ShiftListParams,
  AttendanceDeviceInput,
  AttendanceDeviceListParams,
  AttendanceScanInput,
  AttendanceMonitoringListParams,
  AttendanceReadinessParams,
  AttendanceFinalizationListParams,
  AttendanceFinalizationRunInput,
  AttendanceCorrectionListParams,
  AttendanceCorrectionInput,
  AttendanceCorrectionReviewInput,
  AttendanceClassificationEmployeeListParams,
  AttendanceClassificationListParams,
  AttendanceClassificationInput,
  AttendanceClassificationReviewInput,
  AttendanceClassificationReverseInput,
  AttendanceRecapDayListParams,
  AttendanceRecapExportInput,
  AttendanceRecapListParams,
  AttendanceRecapMatrixListParams,
  HistoricalShiftAssignmentApplyInput,
  HistoricalShiftAssignmentInput,
  AttendanceBulkReviewInput,
  AttendanceBulkFinalizationInput,
  AttendanceBulkFinalizationRunInput,
  AttendanceBulkCorrectionInput,
  AttendanceBulkClassificationInput,
  AttendanceDeviceActivationPurpose,
  AttendanceBatchInputPreviewInput,
  AttendanceBatchInputRunInput,
  AttendanceBatchDeletePreviewInput,
  AttendanceBatchDeleteInput,
  AttendanceImportRow,
  ShiftAssignmentPlanApplyInput,
  ShiftAssignmentPlanPreviewInput,
} from '../domain'
import { httpAttendanceRepository } from './http-attendance-repository'

export type ShiftBackdatePreview = {
  previewToken: string
  canApply: boolean
  items: {
    employeeUid: string
    employeeNumber: string
    employeeName: string
    canApply: boolean
    blockers: string[]
    attendanceCount: number
  }[]
}
export const usePreviewShiftBackdate = () =>
  useMutation({
    mutationFn: async (input: ShiftAssignmentBatchInput) =>
      (
        await apiClient.post<ShiftBackdatePreview>(
          '/attendance/shift-assignments/backdate/preview',
          input
        )
      ).data,
  })
export const useApplyShiftBackdate = () =>
  useAttendanceMutation(
    async (
      input: ShiftAssignmentBatchInput & {
        reason: string
        previewToken: string
      }
    ) =>
      (
        await apiClient.post<{
          createdCount: number
          invalidatedFinalizationCount: number
        }>('/attendance/shift-assignments/backdate/apply', input)
      ).data,
    true
  )

export const attendanceKeys = {
  all: ['attendance'] as const,
  foundation: () => [...attendanceKeys.all, 'foundation'] as const,
  shifts: (params?: ShiftListParams) =>
    [...attendanceKeys.all, 'shifts', params] as const,
  assignments: (params?: ShiftAssignmentListParams) =>
    [...attendanceKeys.all, 'shift-assignments', params] as const,
  candidates: (params?: ShiftAssignmentCandidateListParams) =>
    [...attendanceKeys.all, 'shift-assignment-candidates', params] as const,
  devices: (params?: AttendanceDeviceListParams) =>
    [...attendanceKeys.all, 'devices', params] as const,
  monitoring: (params?: AttendanceMonitoringListParams) =>
    [...attendanceKeys.all, 'monitoring', params] as const,
  readiness: (params?: AttendanceReadinessParams) =>
    [...attendanceKeys.all, 'readiness', params] as const,
  recordTimeline: (attendanceUid: string) =>
    [...attendanceKeys.all, 'record-timeline', attendanceUid] as const,
  finalizations: (params: AttendanceFinalizationListParams) =>
    [...attendanceKeys.all, 'finalizations', params] as const,
  corrections: (params?: AttendanceCorrectionListParams) =>
    [...attendanceKeys.all, 'corrections', params] as const,
  correction: (uid: string) =>
    [...attendanceKeys.all, 'corrections', uid] as const,
  classificationEmployees: (
    params: AttendanceClassificationEmployeeListParams
  ) => [...attendanceKeys.all, 'classification-employees', params] as const,
  classifications: (params?: AttendanceClassificationListParams) =>
    [...attendanceKeys.all, 'classifications', params] as const,
  classification: (uid: string) =>
    [...attendanceKeys.all, 'classifications', uid] as const,
  recaps: (params: AttendanceRecapListParams) =>
    [...attendanceKeys.all, 'recaps', params] as const,
  recapMatrix: (params: AttendanceRecapMatrixListParams) =>
    [...attendanceKeys.all, 'recaps', 'matrix', params] as const,
  recapDays: (employeeUid: string, params: AttendanceRecapDayListParams) =>
    [...attendanceKeys.all, 'recaps', employeeUid, 'days', params] as const,
}

export const attendanceFoundationOptions = () =>
  queryOptions({
    queryKey: attendanceKeys.foundation(),
    queryFn: () => httpAttendanceRepository.getFoundation(),
    staleTime: 5 * 60 * 1000,
  })

export function useAttendanceFoundation(enabled = true) {
  return useQuery({ ...attendanceFoundationOptions(), enabled })
}

export const usePreviewAttendanceBatchInput = () =>
  useMutation({
    mutationFn: (input: AttendanceBatchInputPreviewInput) =>
      httpAttendanceRepository.previewBatchInput(input),
  })

export const useRunAttendanceBatchInput = () =>
  useAttendanceMutation((input: AttendanceBatchInputRunInput) =>
    httpAttendanceRepository.runBatchInput(input)
  )

export const usePreviewAttendanceBatchDelete = () =>
  useMutation({
    mutationFn: (input: AttendanceBatchDeletePreviewInput) =>
      httpAttendanceRepository.previewBatchDelete(input),
  })

export const useDeleteAttendanceBatch = () =>
  useAttendanceMutation((input: AttendanceBatchDeleteInput) =>
    httpAttendanceRepository.deleteBatch(input)
  )

export const fetchAttendanceImportTemplateEmployees = (businessDate: string) =>
  httpAttendanceRepository.getImportTemplateEmployees(businessDate)

export const usePreviewAttendanceImport = () =>
  useMutation({
    mutationFn: (rows: AttendanceImportRow[]) =>
      httpAttendanceRepository.previewImport(rows),
  })

export const useImportAttendance = () =>
  useAttendanceMutation(
    (input: {
      rows: AttendanceImportRow[]
      reason: string
      idempotencyKey: string
    }) => httpAttendanceRepository.importAttendance(input)
  )

export const useShifts = (params: ShiftListParams) =>
  useQuery({
    queryKey: attendanceKeys.shifts(params),
    queryFn: () => httpAttendanceRepository.listShifts(params),
    placeholderData: keepPreviousData,
  })

export const useShiftAssignments = (params: ShiftAssignmentListParams) =>
  useQuery({
    queryKey: attendanceKeys.assignments(params),
    queryFn: () => httpAttendanceRepository.listShiftAssignments(params),
    placeholderData: keepPreviousData,
  })

export const useShiftAssignmentCandidates = (
  params: ShiftAssignmentCandidateListParams,
  enabled = true
) =>
  useQuery({
    queryKey: attendanceKeys.candidates(params),
    queryFn: () =>
      httpAttendanceRepository.listShiftAssignmentCandidates(params),
    placeholderData: keepPreviousData,
    enabled,
  })

const useAttendanceMutation = <TInput, TResult = void>(
  mutationFn: (input: TInput) => Promise<TResult>,
  affectsReadiness = false
) => {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: attendanceKeys.all }),
        ...(affectsReadiness
          ? [
              client.invalidateQueries({
                queryKey: ['employees', 'onboarding-readiness'],
              }),
            ]
          : []),
      ]),
  })
}

export const useSelectShiftCandidates = () =>
  useMutation({
    mutationFn: (input: ShiftAssignmentCandidateListParams) =>
      httpAttendanceRepository.listShiftAssignmentCandidates(input),
  })

export const useSaveShift = () =>
  useAttendanceMutation(({ input, uid }: { input: ShiftInput; uid?: string }) =>
    httpAttendanceRepository.saveShift(input, uid)
  )
export const useDeleteShift = () =>
  useAttendanceMutation((uid: string) =>
    httpAttendanceRepository.deleteShift(uid)
  )
export const useCreateShiftAssignments = () =>
  useAttendanceMutation(
    (input: ShiftAssignmentBatchInput) =>
      httpAttendanceRepository.createShiftAssignments(input),
    true
  )
export const usePreviewShiftAssignmentPlan = () =>
  useMutation({
    mutationFn: (input: ShiftAssignmentPlanPreviewInput) =>
      httpAttendanceRepository.previewShiftAssignmentPlan(input),
  })
export const useApplyShiftAssignmentPlan = () =>
  useAttendanceMutation(
    (input: ShiftAssignmentPlanApplyInput) =>
      httpAttendanceRepository.applyShiftAssignmentPlan(input),
    true
  )
export const usePreviewHistoricalShiftAssignment = () =>
  useMutation({
    mutationFn: (input: HistoricalShiftAssignmentInput) =>
      httpAttendanceRepository.previewHistoricalShiftAssignment(input),
  })
export const useApplyHistoricalShiftAssignment = () =>
  useAttendanceMutation(
    (input: HistoricalShiftAssignmentApplyInput) =>
      httpAttendanceRepository.applyHistoricalShiftAssignment(input),
    true
  )
export const useDeleteShiftAssignment = () =>
  useAttendanceMutation(
    (request: { uid: string; reason: string; confirmation: 'HAPUS' }) =>
      httpAttendanceRepository.deleteShiftAssignment(request.uid, {
        reason: request.reason,
        confirmation: request.confirmation,
      }),
    true
  )

export const useAttendanceDevices = (params: AttendanceDeviceListParams) =>
  useQuery({
    queryKey: attendanceKeys.devices(params),
    queryFn: () => httpAttendanceRepository.listDevices(params),
    placeholderData: keepPreviousData,
  })

export const useSaveAttendanceDevice = () =>
  useAttendanceMutation(
    ({ input, uid }: { input: AttendanceDeviceInput; uid?: string }) =>
      httpAttendanceRepository.saveDevice(input, uid)
  )

export const useDeleteAttendanceDevice = () =>
  useAttendanceMutation((uid: string) =>
    httpAttendanceRepository.deleteDevice(uid)
  )

export const useRegenerateDeviceActivation = () =>
  useAttendanceMutation(
    ({
      uid,
      purpose,
    }: {
      uid: string
      purpose: AttendanceDeviceActivationPurpose
    }) => httpAttendanceRepository.regenerateDeviceActivation(uid, purpose)
  )

export const useActivateAttendanceDevice = () =>
  useMutation({
    mutationFn: (activationCode: string) =>
      httpAttendanceRepository.activateDevice(activationCode),
  })

export const useAttendanceScan = () =>
  useMutation({
    mutationFn: ({
      input,
      deviceToken,
    }: {
      input: AttendanceScanInput
      deviceToken: string
    }) => httpAttendanceRepository.scanAttendance(input, deviceToken),
  })

export const useAttendanceMonitoring = (
  params: AttendanceMonitoringListParams,
  enabled = true
) =>
  useQuery({
    queryKey: attendanceKeys.monitoring(params),
    queryFn: () => httpAttendanceRepository.listMonitoring(params),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useAttendanceReadiness = (
  params: AttendanceReadinessParams = {},
  enabled = true
) =>
  useQuery({
    queryKey: attendanceKeys.readiness(params),
    queryFn: () => httpAttendanceRepository.getReadiness(params),
    staleTime: 60 * 1000,
    enabled,
  })

export const useAttendanceRecordTimeline = (attendanceUid?: string) =>
  useQuery({
    queryKey: attendanceKeys.recordTimeline(attendanceUid ?? ''),
    queryFn: () =>
      httpAttendanceRepository.getRecordTimeline(attendanceUid ?? ''),
    enabled: Boolean(attendanceUid),
  })

export const useAttendanceFinalizations = (
  params: AttendanceFinalizationListParams
) =>
  useQuery({
    queryKey: attendanceKeys.finalizations(params),
    queryFn: () => httpAttendanceRepository.listFinalizations(params),
  })

export const useRunAttendanceFinalization = () =>
  useAttendanceMutation((input: AttendanceFinalizationRunInput) =>
    httpAttendanceRepository.runFinalization(input)
  )

export const usePreviewBulkAttendanceFinalization = () =>
  useMutation({
    mutationFn: (input: AttendanceBulkFinalizationInput) =>
      httpAttendanceRepository.previewBulkFinalization(input),
  })

export const useRunBulkAttendanceFinalization = () =>
  useAttendanceMutation((input: AttendanceBulkFinalizationRunInput) =>
    httpAttendanceRepository.runBulkFinalization(input)
  )

export const useAttendanceRecaps = (
  params: AttendanceRecapListParams,
  enabled = true
) =>
  useQuery({
    queryKey: attendanceKeys.recaps(params),
    queryFn: () => httpAttendanceRepository.listRecaps(params),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useAttendanceRecapMatrix = (
  params: AttendanceRecapMatrixListParams,
  enabled = true
) =>
  useQuery({
    queryKey: attendanceKeys.recapMatrix(params),
    queryFn: () => httpAttendanceRepository.listRecapMatrix(params),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useAttendanceRecapDays = (
  employeeUid: string | undefined,
  params: AttendanceRecapDayListParams
) =>
  useQuery({
    queryKey: attendanceKeys.recapDays(employeeUid ?? '', params),
    queryFn: () => httpAttendanceRepository.listRecapDays(employeeUid!, params),
    enabled: Boolean(employeeUid),
  })

export const useExportAttendanceRecaps = () =>
  useMutation({
    mutationFn: (input: AttendanceRecapExportInput) =>
      httpAttendanceRepository.exportRecaps(input),
  })

export const useAttendanceCorrections = (
  params: AttendanceCorrectionListParams
) =>
  useQuery({
    queryKey: attendanceKeys.corrections(params),
    queryFn: () => httpAttendanceRepository.listCorrections(params),
    placeholderData: keepPreviousData,
  })

export const useAttendanceCorrection = (uid?: string) =>
  useQuery({
    queryKey: attendanceKeys.correction(uid ?? ''),
    queryFn: () => httpAttendanceRepository.getCorrection(uid ?? ''),
    enabled: Boolean(uid),
  })

export const useCreateAttendanceCorrection = () =>
  useAttendanceMutation((input: AttendanceCorrectionInput) =>
    httpAttendanceRepository.createCorrection(input)
  )

export const useBulkCreateAttendanceCorrections = () =>
  useAttendanceMutation((input: AttendanceBulkCorrectionInput) =>
    httpAttendanceRepository.bulkCreateCorrections(input)
  )

export const useReviewAttendanceCorrection = () =>
  useAttendanceMutation(
    ({ uid, input }: { uid: string; input: AttendanceCorrectionReviewInput }) =>
      httpAttendanceRepository.reviewCorrection(uid, input)
  )

export const useBulkReviewAttendanceCorrections = () =>
  useAttendanceMutation((input: AttendanceBulkReviewInput) =>
    httpAttendanceRepository.bulkReviewCorrections(input)
  )

export const useAttendanceClassificationEmployees = (
  params: AttendanceClassificationEmployeeListParams,
  enabled = true
) =>
  useQuery({
    queryKey: attendanceKeys.classificationEmployees(params),
    queryFn: () => httpAttendanceRepository.listClassificationEmployees(params),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useAttendanceClassifications = (
  params: AttendanceClassificationListParams
) =>
  useQuery({
    queryKey: attendanceKeys.classifications(params),
    queryFn: () => httpAttendanceRepository.listClassifications(params),
    placeholderData: keepPreviousData,
  })

export const useAttendanceClassification = (uid?: string) =>
  useQuery({
    queryKey: attendanceKeys.classification(uid ?? ''),
    queryFn: () => httpAttendanceRepository.getClassification(uid!),
    enabled: Boolean(uid),
  })

export const useCreateAttendanceClassification = () =>
  useAttendanceMutation((input: AttendanceClassificationInput) =>
    httpAttendanceRepository.createClassification(input)
  )

export const useBulkCreateAttendanceClassifications = () =>
  useAttendanceMutation((input: AttendanceBulkClassificationInput) =>
    httpAttendanceRepository.bulkCreateClassifications(input)
  )

export const useReviewAttendanceClassification = () =>
  useAttendanceMutation(
    ({
      uid,
      input,
    }: {
      uid: string
      input: AttendanceClassificationReviewInput
    }) => httpAttendanceRepository.reviewClassification(uid, input)
  )

export const useBulkReviewAttendanceClassifications = () =>
  useAttendanceMutation((input: AttendanceBulkReviewInput) =>
    httpAttendanceRepository.bulkReviewClassifications(input)
  )

export const useCancelAttendanceClassification = () =>
  useAttendanceMutation((uid: string) =>
    httpAttendanceRepository.cancelClassification(uid)
  )

export const useReverseAttendanceClassification = () =>
  useAttendanceMutation(
    ({
      uid,
      input,
    }: {
      uid: string
      input: AttendanceClassificationReverseInput
    }) => httpAttendanceRepository.reverseClassification(uid, input)
  )

export const uploadAttendanceClassificationAttachment = (file: File) =>
  httpAttendanceRepository.uploadClassificationAttachment(file)
