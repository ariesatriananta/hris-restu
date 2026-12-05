import { useCallback, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CalendarClock, Plus, UserRoundCog } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import type { NavigateFn } from '@/hooks/use-table-url-state'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Main } from '@/components/layout/main'
import { hasPermission } from '@/features/auth/permissions'
import { OnboardingSteps } from '../employees/components/onboarding-steps'
import { getEmployeeOnboardingReadiness } from '../employees/data/http-employee-repository'
import { employeeKeys } from '../employees/data/queries'
import {
  useDeleteShift,
  useDeleteShiftAssignment,
  useAttendanceFoundation,
  useShiftAssignments,
  useShifts,
} from './data/queries'
import type {
  Shift,
  ShiftAssignment,
  ShiftAssignmentListParams,
  ShiftListParams,
} from './domain'
import { ShiftAssignmentHistoryDialog } from './shift-assignment-history-dialog'
import { ShiftAssignmentPlanner } from './shift-assignment-planner'
import { ShiftAssignmentDialog, ShiftDialog } from './shift-dialogs'
import { ShiftAssignmentTable, ShiftTable } from './shift-tables'

export function MasterShiftPage({
  search,
  navigate,
}: {
  search: Record<string, unknown>
  navigate: NavigateFn
}) {
  const tab = search.tab === 'assignment' ? 'assignment' : 'shift'
  const routerNavigate = useNavigate()
  const queryClient = useQueryClient()
  const session = useAuthStore((state) => state.session)
  const onboardingEmployeeUids = useMemo(
    () =>
      stringValue(search.employeeUids)
        ?.split(',')
        .map((uid) => uid.trim())
        .filter(Boolean) ?? [],
    [search.employeeUids]
  )
  const setupAttendance =
    search.setupAttendance === true && onboardingEmployeeUids.length > 0
  const plannerMode = setupAttendance && search.assignmentView === 'planner'
  const [pendingOnboardingEmployeeUids, setPendingOnboardingEmployeeUids] =
    useState(onboardingEmployeeUids)
  const [shiftDialogOpen, setShiftDialogOpen] = useState(false)
  const [assignmentDialogOpen, setAssignmentDialogOpen] = useState(
    setupAttendance && !plannerMode
  )
  const [editingShift, setEditingShift] = useState<Shift>()
  const [deleteShiftTarget, setDeleteShiftTarget] = useState<Shift>()
  const [deleteAssignmentTarget, setDeleteAssignmentTarget] =
    useState<ShiftAssignment>()
  const [deleteAssignmentReason, setDeleteAssignmentReason] = useState('')
  const [deleteAssignmentConfirmation, setDeleteAssignmentConfirmation] =
    useState('')
  const [correctionAssignmentTarget, setCorrectionAssignmentTarget] =
    useState<ShiftAssignment>()
  const shiftParams: ShiftListParams = {
    query: stringValue(search.filter),
    site: arrayValue(search.site),
    isActive: arrayValue(search.isActive),
    page: numberValue(search.page, 1),
    pageSize: numberValue(search.pageSize, 50),
  }
  const assignmentParams: ShiftAssignmentListParams = {
    query: stringValue(search.filter),
    site: arrayValue(search.site),
    employeeType: arrayValue(search.employeeType),
    productionModule: arrayValue(search.productionModule),
    productionSection: arrayValue(search.productionSection),
    shiftUid: arrayValue(search.shiftUid),
    status: arrayValue(search.status),
    page: numberValue(search.page, 1),
    pageSize: numberValue(search.pageSize, 50),
  }
  const shifts = useShifts(shiftParams)
  const foundation = useAttendanceFoundation()
  const assignmentShifts = useShifts({ page: 1, pageSize: 500 })
  const assignments = useShiftAssignments(assignmentParams)
  const deleteShift = useDeleteShift()
  const deleteAssignment = useDeleteShiftAssignment()
  const editShift = useCallback((shift: Shift) => {
    setEditingShift(shift)
    setShiftDialogOpen(true)
  }, [])
  const requestDeleteShift = useCallback(
    (shift: Shift) => setDeleteShiftTarget(shift),
    []
  )
  const requestDeleteAssignment = useCallback((assignment: ShiftAssignment) => {
    setDeleteAssignmentTarget(assignment)
    setDeleteAssignmentReason('')
    setDeleteAssignmentConfirmation('')
  }, [])
  const allShifts = assignmentShifts.data?.items ?? []
  const siteOptions =
    foundation.data?.sites.map((site) => ({
      value: site.code,
      label: site.name,
    })) ?? []
  const selectedSites = assignmentParams.site ?? []
  const selectedModules = assignmentParams.productionModule ?? []
  const productionModules = foundation.data?.lookups.productionModules ?? []
  const productionSections = foundation.data?.lookups.productionSections ?? []
  const productionModuleOptions = dedupeOptions(
    productionModules
      .filter(
        (module) =>
          !selectedSites.length ||
          selectedSites.includes(module.site as Shift['site'])
      )
      .map((module) => ({
        value: module.uid,
        label: `${module.code} · ${module.name}`,
      }))
  )
  const productionSectionOptions = dedupeOptions(
    productionSections
      .filter(
        (section) =>
          (!selectedSites.length ||
            selectedSites.includes(section.site as Shift['site'])) &&
          (!selectedModules.length ||
            selectedModules.includes(section.moduleUid))
      )
      .map((section) => ({
        value: section.uid,
        label: `${section.code} · ${section.name}`,
      }))
  )

  const completeOnboardingShift = async (assignedEmployeeUids: string[]) => {
    if (!setupAttendance) return
    const assigned = new Set(assignedEmployeeUids)
    const remaining = pendingOnboardingEmployeeUids.filter(
      (uid) => !assigned.has(uid)
    )
    setPendingOnboardingEmployeeUids(remaining)
    if (remaining.length) {
      navigate({
        search: (previous) => ({
          ...previous,
          employeeUids: remaining.join(','),
        }),
        replace: true,
      })
      toast.info(
        `${remaining.length} karyawan masih perlu disiapkan penugasan Shift.`
      )
      return
    }
    toast.success('Penugasan Shift selesai. Memeriksa kesiapan Produksi.')
    let readiness
    try {
      await queryClient.invalidateQueries({
        queryKey: employeeKeys.onboardingReadiness(),
      })
      readiness = await queryClient.fetchQuery({
        queryKey: employeeKeys.onboardingReadiness(),
        queryFn: ({ signal }) => getEmployeeOnboardingReadiness(signal),
      })
    } catch {
      toast.warning(
        'Shift sudah tersimpan, tetapi langkah berikutnya belum dapat diperiksa. Lanjutkan kembali dari Data Karyawan.'
      )
      void routerNavigate({ to: '/karyawan/data-karyawan' })
      return
    }
    const onboardingSet = new Set(onboardingEmployeeUids)
    const productionEmployeeUids = readiness.items
      .filter(
        (item) =>
          onboardingSet.has(item.employeeUid) &&
          item.stage === 'NEEDS_PRODUCTION_ASSIGNMENT'
      )
      .map((item) => item.employeeUid)
    if (!productionEmployeeUids.length) {
      toast.success(
        'Onboarding selesai. Karyawan sudah siap digunakan sesuai perannya.'
      )
      void routerNavigate({ to: '/karyawan/data-karyawan' })
      return
    }
    const canManageProduction =
      hasPermission(session, 'production.view') &&
      hasPermission(session, 'production.manage_master')
    if (!canManageProduction) {
      toast.warning(
        'Penugasan pekerjaan Produksi perlu dilanjutkan oleh pengguna yang memiliki akses Master Produksi.'
      )
      void routerNavigate({ to: '/karyawan/data-karyawan' })
      return
    }
    void routerNavigate({
      to: '/produksi/master-pekerjaan',
      search: {
        tab: 'assignments',
        assignmentView: 'readiness',
        setupProduction: true,
        employeeUids: productionEmployeeUids.join(','),
      },
    })
  }

  if (plannerMode) {
    return (
      <Main>
        <div className='mb-5 max-w-4xl'>
          <OnboardingSteps activeStep={4} />
        </div>
        <div className='mb-6'>
          <p className='text-sm font-medium text-primary'>Attendance</p>
          <h1 className='text-2xl font-bold tracking-tight sm:text-3xl'>
            Siapkan Shift Karyawan
          </h1>
          <p className='text-muted-foreground'>
            Atur rekomendasi Shift dan tanggal mulai per karyawan dalam satu
            proses yang aman.
          </p>
        </div>
        <ShiftAssignmentPlanner
          employeeUids={pendingOnboardingEmployeeUids}
          onApplied={completeOnboardingShift}
          onCancel={() =>
            void routerNavigate({ to: '/karyawan/data-karyawan' })
          }
        />
      </Main>
    )
  }
  return (
    <Main>
      {setupAttendance && (
        <div className='mb-5 max-w-4xl'>
          <OnboardingSteps activeStep={4} />
        </div>
      )}
      <div className='mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end'>
        <div>
          <p className='text-sm font-medium text-primary'>Attendance</p>
          <h1 className='text-2xl font-bold tracking-tight sm:text-3xl'>
            Master Shift
          </h1>
          <p className='text-muted-foreground'>
            Atur atau ganti shift tanpa menghapus histori penugasan sebelumnya.
          </p>
        </div>
        {tab === 'shift' ? (
          <Button
            onClick={() => {
              setEditingShift(undefined)
              setShiftDialogOpen(true)
            }}
          >
            <Plus /> Tambah Shift
          </Button>
        ) : (
          <Button onClick={() => setAssignmentDialogOpen(true)}>
            <UserRoundCog /> Atur / Ganti Shift
          </Button>
        )}
      </div>
      <Tabs
        value={tab}
        onValueChange={(value) =>
          navigate({
            search: (previous) => ({
              ...previous,
              tab: value === 'shift' ? undefined : value,
              page: undefined,
              filter: undefined,
              isActive: undefined,
              employeeType: undefined,
              productionModule: undefined,
              productionSection: undefined,
              shiftUid: undefined,
              status: undefined,
            }),
          })
        }
        className='space-y-4'
      >
        <TabsList className='h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl p-1 sm:w-fit'>
          <TabsTrigger value='shift' className='h-10 flex-none gap-2 px-4'>
            <CalendarClock /> Master Shift
          </TabsTrigger>
          <TabsTrigger value='assignment' className='h-10 flex-none gap-2 px-4'>
            <UserRoundCog /> Penugasan & Histori
          </TabsTrigger>
        </TabsList>
        <TabsContent value='shift'>
          <ShiftTable
            result={shifts}
            search={search}
            navigate={navigate}
            onEdit={editShift}
            onDelete={requestDeleteShift}
            siteOptions={siteOptions}
          />
        </TabsContent>
        <TabsContent value='assignment'>
          <ShiftAssignmentTable
            result={assignments}
            shifts={allShifts}
            search={search}
            navigate={navigate}
            onDelete={requestDeleteAssignment}
            onCorrect={setCorrectionAssignmentTarget}
            siteOptions={siteOptions}
            productionModuleOptions={productionModuleOptions}
            productionSectionOptions={productionSectionOptions}
          />
        </TabsContent>
      </Tabs>
      {shiftDialogOpen && (
        <ShiftDialog
          value={editingShift}
          open
          onOpenChange={setShiftDialogOpen}
          siteOptions={siteOptions as { value: Shift['site']; label: string }[]}
        />
      )}
      {assignmentDialogOpen && (
        <ShiftAssignmentDialog
          key={pendingOnboardingEmployeeUids.join(',') || 'manual'}
          open
          onOpenChange={setAssignmentDialogOpen}
          backdateGoLiveDate={
            !setupAttendance
              ? foundation.data?.configuration.goLiveDate
              : undefined
          }
          shifts={allShifts}
          siteOptions={siteOptions as { value: Shift['site']; label: string }[]}
          productionModules={productionModules}
          productionSections={productionSections}
          initialEmployeeUids={
            setupAttendance ? pendingOnboardingEmployeeUids : undefined
          }
          onAssigned={async (assignedEmployeeUids) => {
            if (!setupAttendance) return
            const assigned = new Set(assignedEmployeeUids)
            const remaining = pendingOnboardingEmployeeUids.filter(
              (uid) => !assigned.has(uid)
            )
            setPendingOnboardingEmployeeUids(remaining)
            if (remaining.length) {
              navigate({
                search: (previous) => ({
                  ...previous,
                  employeeUids: remaining.join(','),
                }),
                replace: true,
              })
              toast.info(
                `${remaining.length} karyawan dari site lain masih perlu disiapkan. Lanjutkan dengan shift site berikutnya.`
              )
              setTimeout(() => setAssignmentDialogOpen(true), 0)
              return
            }
            toast.success(
              'Penugasan shift selesai. Memeriksa kesiapan Produksi.'
            )
            let readiness
            try {
              await queryClient.invalidateQueries({
                queryKey: employeeKeys.onboardingReadiness(),
              })
              readiness = await queryClient.fetchQuery({
                queryKey: employeeKeys.onboardingReadiness(),
                queryFn: ({ signal }) => getEmployeeOnboardingReadiness(signal),
              })
            } catch {
              toast.warning(
                'Shift sudah tersimpan, tetapi langkah berikutnya belum dapat diperiksa. Lanjutkan kembali dari Data Karyawan.'
              )
              void routerNavigate({ to: '/karyawan/data-karyawan' })
              return
            }
            const onboardingSet = new Set(onboardingEmployeeUids)
            const productionEmployeeUids = readiness.items
              .filter(
                (item) =>
                  onboardingSet.has(item.employeeUid) &&
                  item.stage === 'NEEDS_PRODUCTION_ASSIGNMENT'
              )
              .map((item) => item.employeeUid)
            if (!productionEmployeeUids.length) {
              toast.success(
                'Onboarding selesai. Karyawan sudah siap digunakan sesuai perannya.'
              )
              void routerNavigate({ to: '/karyawan/data-karyawan' })
              return
            }
            const canManageProduction =
              hasPermission(session, 'production.view') &&
              hasPermission(session, 'production.manage_master')
            if (!canManageProduction) {
              toast.warning(
                'Penugasan pekerjaan Produksi perlu dilanjutkan oleh pengguna yang memiliki akses Master Produksi.'
              )
              void routerNavigate({ to: '/karyawan/data-karyawan' })
              return
            }
            void routerNavigate({
              to: '/produksi/master-pekerjaan',
              search: {
                tab: 'assignments',
                assignmentView: 'readiness',
                setupProduction: true,
                employeeUids: productionEmployeeUids.join(','),
              },
            })
          }}
        />
      )}
      {correctionAssignmentTarget && (
        <ShiftAssignmentHistoryDialog
          key={correctionAssignmentTarget.uid}
          assignment={correctionAssignmentTarget}
          shifts={allShifts}
          goLiveDate={
            foundation.data?.configuration.goLiveDate ?? todayJakarta()
          }
          open
          onOpenChange={(open) =>
            !open && setCorrectionAssignmentTarget(undefined)
          }
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteShiftTarget)}
        onOpenChange={(open) => !open && setDeleteShiftTarget(undefined)}
        title='Hapus shift?'
        desc={`Shift ${deleteShiftTarget?.name ?? ''} akan dihapus permanen. Penugasan yang belum dipakai dapat ikut dibersihkan oleh server.`}
        confirmText='Hapus shift'
        destructive
        isLoading={deleteShift.isPending}
        handleConfirm={() => {
          if (!deleteShiftTarget) return
          deleteShift.mutate(deleteShiftTarget.uid, {
            onSuccess: () => {
              toast.success('Shift berhasil dihapus.')
              setDeleteShiftTarget(undefined)
            },
            onError: (error) => {
              toast.error(apiMessage(error, 'Shift gagal dihapus.'))
              setDeleteShiftTarget(undefined)
            },
          })
        }}
      />
      <Dialog
        open={Boolean(deleteAssignmentTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteAssignmentTarget(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Penugasan Shift?</DialogTitle>
            <DialogDescription>
              Penugasan {deleteAssignmentTarget?.employeeName ?? ''} pada Shift{' '}
              {deleteAssignmentTarget?.shiftName ?? ''} akan dihapus permanen.
              Data yang sudah dipakai Attendance tetap dilindungi.
            </DialogDescription>
          </DialogHeader>
          <div className='space-y-2'>
            <label className='text-sm font-medium'>Alasan penghapusan</label>
            <Textarea
              value={deleteAssignmentReason}
              onChange={(event) =>
                setDeleteAssignmentReason(event.target.value)
              }
              placeholder='Jelaskan alasan penugasan ini dihapus.'
            />
          </div>
          <div className='space-y-2'>
            <label className='text-sm font-medium'>
              Ketik HAPUS untuk konfirmasi
            </label>
            <Input
              value={deleteAssignmentConfirmation}
              onChange={(event) =>
                setDeleteAssignmentConfirmation(event.target.value)
              }
              placeholder='HAPUS'
            />
          </div>
          <DialogFooter>
            <Button
              variant='outline'
              onClick={() => setDeleteAssignmentTarget(undefined)}
            >
              Batal
            </Button>
            <Button
              variant='destructive'
              disabled={
                deleteAssignmentReason.trim().length < 10 ||
                deleteAssignmentConfirmation.trim().toUpperCase() !== 'HAPUS' ||
                deleteAssignment.isPending
              }
              onClick={() => {
                if (!deleteAssignmentTarget) return
                deleteAssignment.mutate(
                  {
                    uid: deleteAssignmentTarget.uid,
                    reason: deleteAssignmentReason.trim(),
                    confirmation: 'HAPUS',
                  },
                  {
                    onSuccess: () => {
                      toast.success('Penugasan shift berhasil dihapus.')
                      setDeleteAssignmentTarget(undefined)
                    },
                    onError: (error) =>
                      toast.error(
                        apiMessage(error, 'Penugasan shift gagal dihapus.')
                      ),
                  }
                )
              }}
            >
              Hapus Penugasan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Main>
  )
}

function stringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined
}
function numberValue(value: unknown, fallback: number) {
  return typeof value === 'number' ? value : fallback
}
function arrayValue<T extends string>(value: unknown): T[] | undefined {
  return Array.isArray(value) && value.length ? (value as T[]) : undefined
}
function apiMessage(error: unknown, fallback: string) {
  return isAxiosError<{ message?: string }>(error)
    ? (error.response?.data.message ?? fallback)
    : fallback
}

function dedupeOptions<T extends { value: string }>(items: T[]) {
  return [...new Map(items.map((item) => [item.value, item])).values()]
}

function todayJakarta() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${value.year}-${value.month}-${value.day}`
}
