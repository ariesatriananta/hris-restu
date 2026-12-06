import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import type { Employee } from '../domain'

export type SiteAssistance = {
  uid: string
  employeeUid: string
  employeeNumber: string
  fullName: string
  homeSite: string
  hostSite: string
  hostSiteUid: string
  effectiveFrom: string
  effectiveTo: string | null
  status: 'ACTIVE' | 'CANCELLED'
  shiftName?: string
  moduleName?: string
  sectionName?: string
  jobName?: string
}
export type SiteAssistanceContext = {
  sites: { uid: string; code: string; name: string }[]
  shifts: { uid: string; hostSiteUid: string; code: string; name: string }[]
  moduleSections: {
    uid: string
    hostSiteUid: string
    moduleName: string
    sectionName: string
  }[]
  jobs: { uid: string; code: string; name: string }[]
}
export type SiteAssistanceInput = {
  employeeUids: string[]
  hostSiteUid: string
  shiftUid: string
  productionModuleSectionUid: string
  productionJobUid: string
  effectiveFrom: string
  effectiveTo?: string | null
  workDays: number[]
  trainingDailyRate?: number
  notes?: string
}
export const siteAssistanceKeys = {
  all: ['employee-site-assistances'] as const,
}
export function useSiteAssistanceContext(enabled: boolean) {
  return useQuery({
    queryKey: [...siteAssistanceKeys.all, 'context'],
    queryFn: async () =>
      (
        await apiClient.get<SiteAssistanceContext>(
          '/employees/site-assistances/context'
        )
      ).data,
    enabled,
    staleTime: 5 * 60_000,
  })
}
export function useSiteAssistances(
  employeeUid: string,
  page = 1,
  enabled = true
) {
  return useQuery({
    queryKey: [...siteAssistanceKeys.all, employeeUid, page],
    queryFn: async () =>
      (
        await apiClient.get<{ items: SiteAssistance[] }>(
          '/employees/site-assistances',
          {
            params: { employeeUid, limit: 50 },
          }
        )
      ).data,
    enabled: enabled && Boolean(employeeUid),
    staleTime: 30_000,
  })
}
export function useSaveSiteAssistance() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (
      input:
        | SiteAssistanceInput
        | { uid: string; action: 'end'; effectiveTo: string }
        | { uid: string; action: 'cancel' }
    ) => {
      if ('action' in input) {
        return input.action === 'end'
          ? apiClient.patch(`/employees/site-assistances/${input.uid}/end`, {
              effectiveTo: input.effectiveTo,
            })
          : apiClient.post(
              `/employees/site-assistances/${input.uid}/cancel`,
              {}
            )
      }
      return apiClient.post('/employees/site-assistances', input)
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: siteAssistanceKeys.all }),
        client.invalidateQueries({
          queryKey: ['employees'],
          predicate: (query) => query.queryKey[1] !== 'lookups',
        }),
        client.invalidateQueries({ queryKey: ['attendance'] }),
        client.invalidateQueries({ queryKey: ['production'] }),
        client.invalidateQueries({ queryKey: ['payroll-periods'] }),
      ])
    },
  })
}
export function canAssignSiteAssistance(
  employee: Pick<Employee, 'employeeType' | 'employeeStatus'>
) {
  return (
    employee.employeeStatus === 'ACTIVE' &&
    ['BORONGAN', 'TRAINING'].includes(employee.employeeType)
  )
}
export function siteAssistanceState(
  item: Pick<SiteAssistance, 'status' | 'effectiveFrom' | 'effectiveTo'>,
  today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(
    new Date()
  )
) {
  if (item.status === 'CANCELLED') return 'Dibatalkan'
  if (item.effectiveFrom > today) return 'Terjadwal'
  if (item.effectiveTo && item.effectiveTo < today) return 'Selesai'
  return 'Aktif'
}
