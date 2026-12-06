import { useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { Link } from '@tanstack/react-router'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
} from '@tanstack/react-table'
import {
  ArrowRightCircle,
  ArrowRightLeft,
  Copy,
  Eye,
  LoaderCircle,
  Pencil,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import { apiClient } from '@/lib/api-client'
import { usePersistentRowSelection } from '@/hooks/use-persistent-row-selection'
import { useSiteScopeFilter } from '@/hooks/use-site-scope-filter'
import { useTableUrlState, type NavigateFn } from '@/hooks/use-table-url-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DataTableBulkActions,
  DataTablePagination,
  DataTableToolbar,
} from '@/components/data-table'
import { hasPermission } from '@/features/auth/permissions'
import type { EmployeeLookups } from '../data/queries'
import { canAssignSiteAssistance } from '../data/site-assistances'
import type {
  Employee,
  EmployeeOnboardingReadinessItem,
  PaginatedResult,
} from '../domain'
import {
  legacyCopyRows,
  writeLegacyClipboard,
  type LegacyCopyEmployee,
} from '../legacy-copy'
import {
  employeeStatusBadgeClassName,
  employeeStatusBadgeVariant,
  formatDate,
  statusLabel,
} from '../utils'
import { SiteAssistanceDialog } from './site-assistance-dialog'

const filters = [
  {
    columnId: 'isPocokan',
    title: 'Pocokan',
    options: [
      { value: 'true', label: 'Ya' },
      { value: 'false', label: 'Tidak' },
    ],
  },
  {
    columnId: 'site',
    title: 'Site',
    options: ['JEPARA', 'SEMARANG', 'KLATEN'].map((value) => ({
      value,
      label: statusLabel(value),
    })),
  },
  {
    columnId: 'employeeType',
    title: 'Jenis',
    options: ['BORONGAN', 'HARIAN', 'TRAINING', 'BULANAN'].map((value) => ({
      value,
      label: statusLabel(value),
    })),
  },
  {
    columnId: 'employeeStatus',
    title: 'Status',
    options: ['ACTIVE', 'RESIGNED', 'INACTIVE'].map((value) => ({
      value,
      label: statusLabel(value),
    })),
  },
]

export function EmployeesTable({
  data,
  columns,
  search,
  navigate,
  onEdit,
  returnTo,
  isFetching,
  onboardingByEmployeeUid,
  onContinueOnboarding,
  lookups,
  onViewContract,
}: {
  data: PaginatedResult<Employee>
  columns: ColumnDef<Employee>[]
  search: Record<string, unknown>
  navigate: NavigateFn
  onEdit: (employee: Employee) => void
  returnTo?: string
  isFetching?: boolean
  onboardingByEmployeeUid?: Map<string, EmployeeOnboardingReadinessItem>
  onContinueOnboarding?: (item: EmployeeOnboardingReadinessItem) => void
  lookups?: EmployeeLookups
  onViewContract?: (employee: Employee) => void
}) {
  const [sorting, setSorting] = useState<SortingState>([])
  const selection = usePersistentRowSelection(data.items, (row) => row.uid)
  const { rowSelection } = selection
  const [isCopying, setCopying] = useState(false)
  const [assistanceOpen, setAssistanceOpen] = useState(false)
  const session = useAuthStore((state) => state.session)
  const { effectiveSites } = useSiteScopeFilter(
    Array.isArray(search.site) ? search.site : undefined
  )
  const modules = (lookups?.productionModules ?? []).filter(
    (module) =>
      !effectiveSites?.length || effectiveSites.includes(module.siteCode)
  )
  const sections = new Map(
    (lookups?.productionModuleSections ?? []).map((mapping) => [
      mapping.sectionUid,
      { value: mapping.sectionUid, label: mapping.sectionName },
    ])
  )
  const productionFilters = [
    ...filters,
    {
      columnId: 'productionSection',
      title: 'Bagian Produksi',
      options: [...sections.values()].sort((a, b) =>
        a.label.localeCompare(b.label, 'id')
      ),
    },
    {
      columnId: 'productionModule',
      title: 'Modul Produksi',
      options: modules.map((module) => ({
        value: module.uid,
        label:
          effectiveSites?.length === 1
            ? module.name
            : `${module.name} (${statusLabel(module.siteCode)})`,
      })),
    },
  ]
  const tableColumns = useMemo<ColumnDef<Employee>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            aria-label='Pilih semua karyawan di halaman ini'
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && 'indeterminate')
            }
            onCheckedChange={(value) =>
              table.toggleAllPageRowsSelected(Boolean(value))
            }
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Pilih ${row.original.fullName}`}
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
          />
        ),
        enableSorting: false,
        enableHiding: false,
      },
      ...columns,
      {
        id: 'isPocokan',
        accessorFn: (employee) => String(Boolean(employee.isPocokan)),
        header: 'Pocokan',
        cell: ({ row }) => (row.original.isPocokan ? 'Ya' : 'Tidak'),
        enableSorting: false,
        meta: { label: 'Pocokan' },
      },
      {
        id: 'productionModule',
        accessorKey: 'productionModuleUid',
        enableHiding: false,
      },
      {
        id: 'productionSection',
        accessorKey: 'productionSectionUid',
        enableHiding: false,
      },
    ],
    [columns]
  )
  const tableState = useTableUrlState({
    search,
    // An absent status gets the route's ACTIVE default. Keep an explicit []
    // when cleared so users can still view all statuses and use Reset.
    navigate: (options) => {
      const update = options.search
      if (typeof update !== 'function') return navigate(options)
      navigate({
        ...options,
        search: (previous) => {
          const next = update(previous)
          return 'employeeStatus' in next && next.employeeStatus === undefined
            ? { ...next, employeeStatus: [] }
            : next
        },
      })
    },
    globalFilter: { key: 'filter' },
    columnFilters: [
      { columnId: 'site', searchKey: 'site', type: 'array' },
      { columnId: 'isPocokan', searchKey: 'isPocokan', type: 'array' },
      {
        columnId: 'productionModule',
        searchKey: 'productionModule',
        type: 'array',
      },
      {
        columnId: 'productionSection',
        searchKey: 'productionSection',
        type: 'array',
      },
      { columnId: 'employeeType', searchKey: 'employeeType', type: 'array' },
      {
        columnId: 'employeeStatus',
        searchKey: 'employeeStatus',
        type: 'array',
      },
    ],
  })
  const columnFilters: ColumnFiltersState = [
    'site',
    'employeeType',
    'isPocokan',
    'employeeStatus',
    'productionModule',
    'productionSection',
  ].flatMap((id) =>
    Array.isArray(search[id]) && search[id].length
      ? [{ id, value: search[id] }]
      : []
  )
  // TanStack Table sengaja mengembalikan fungsi stateful; ini pola resmi starter.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: data.items,
    columns: tableColumns,
    initialState: {
      columnVisibility: {
        productionModule: false,
        productionSection: false,
        isPocokan: false,
      },
    },
    state: {
      sorting,
      rowSelection,
      globalFilter: tableState.globalFilter,
      columnFilters,
      pagination: tableState.pagination,
    },
    pageCount: Math.max(1, Math.ceil(data.total / data.pageSize)),
    manualPagination: true,
    getRowId: (row) => row.uid,
    enableRowSelection: true,
    onRowSelectionChange: selection.onRowSelectionChange,
    manualFiltering: true,
    onSortingChange: setSorting,
    onGlobalFilterChange: (updater) => {
      tableState.onGlobalFilterChange?.(updater)
    },
    onColumnFiltersChange: (updater) => {
      let next =
        typeof updater === 'function' ? updater(columnFilters) : updater
      const previousSites = columnFilters.find((filter) => filter.id === 'site')
        ?.value as string[] | undefined
      const nextSites = next.find((filter) => filter.id === 'site')?.value as
        | string[]
        | undefined
      if (
        lookups &&
        JSON.stringify(previousSites ?? []) !== JSON.stringify(nextSites ?? [])
      ) {
        const allowedModules = new Set(
          lookups.productionModules
            .filter(
              (module) =>
                !nextSites?.length || nextSites.includes(module.siteCode)
            )
            .map((module) => module.uid)
        )
        next = next
          .map((filter) =>
            filter.id === 'productionModule'
              ? {
                  ...filter,
                  value: (filter.value as string[]).filter((uid) =>
                    allowedModules.has(uid)
                  ),
                }
              : filter
          )
          .filter((filter) => (filter.value as string[]).length > 0)
      }
      tableState.onColumnFiltersChange(next)
    },
    onPaginationChange: (updater) => {
      tableState.onPaginationChange(updater)
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <div className='space-y-4'>
      <DataTableToolbar
        table={table}
        searchPlaceholder='Cari nama, nomor, atau barcode...'
        searchDebounceMs={600}
        filters={productionFilters}
      />
      <DataTableBulkActions
        table={table}
        entityName='karyawan'
        selectedCount={selection.selectedItems.length}
      >
        {hasPermission(session, 'employees.manage') && (
          <Button
            size='sm'
            variant='outline'
            disabled={isFetching}
            onClick={() => {
              if (
                !selection.selectedItems.length ||
                selection.selectedItems.length > 50
              ) {
                toast.error('Pilih 1–50 karyawan per proses.')
                return
              }
              if (
                selection.selectedItems.some(
                  (employee) => !canAssignSiteAssistance(employee)
                )
              ) {
                toast.error(
                  'Perbantuan hanya untuk Borongan/Training yang aktif.'
                )
                return
              }
              setAssistanceOpen(true)
            }}
          >
            <ArrowRightLeft /> Perbantuan Site
          </Button>
        )}
        <Button
          size='sm'
          variant='outline'
          disabled={isCopying || isFetching}
          onClick={async () => {
            const selected = selection.selectedItems
            if (!selected.length) return
            if (selected.length > 500)
              return toast.error(
                'Copy ke Sistem Lama maksimal 500 karyawan sekali proses.'
              )
            setCopying(true)
            try {
              const { data: result } = await apiClient.post<{
                items: LegacyCopyEmployee[]
              }>('/employees/legacy-copy', {
                employeeUids: selected.map((row) => row.uid),
              })
              await writeLegacyClipboard(legacyCopyRows(result.items))
              toast.success(
                `${result.items.length} karyawan disalin. Tempel mulai kolom Timestamp, tanpa header.`
              )
            } catch (error) {
              toast.error(
                isAxiosError<{ message?: string }>(error)
                  ? (error.response?.data?.message ??
                      'Data belum tersalin. Coba muat ulang pilihan karyawan.')
                  : 'Data belum tersalin. Pastikan izin clipboard diizinkan lalu coba lagi.'
              )
            } finally {
              setCopying(false)
            }
          }}
        >
          {isCopying ? <LoaderCircle className='animate-spin' /> : <Copy />}{' '}
          Copy ke Sistem Lama
        </Button>
      </DataTableBulkActions>
      <SiteAssistanceDialog
        employees={selection.selectedItems}
        open={assistanceOpen}
        onOpenChange={setAssistanceOpen}
      />
      {isFetching && (
        <div
          role='status'
          className='flex items-center gap-2 text-xs text-muted-foreground'
        >
          <LoaderCircle className='size-3 animate-spin' /> Memperbarui data...
        </div>
      )}
      {data.items.length === 0 ? (
        <div className='py-10 text-center text-muted-foreground'>
          <Users className='mx-auto mb-2' />
          Tidak ada karyawan yang sesuai filter.
        </div>
      ) : (
        <>
          <div className='hidden rounded-md border md:block'>
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((group) => (
                  <TableRow key={group.id}>
                    {group.headers.map((header) => (
                      <TableHead key={header.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className='grid gap-3 md:hidden'>
            {data.items.map((employee) => (
              <Card key={employee.uid}>
                <CardContent className='p-4'>
                  <label className='mb-2 flex items-center gap-2 text-xs'>
                    <Checkbox
                      checked={Boolean(rowSelection[employee.uid])}
                      onCheckedChange={(value) =>
                        table
                          .getRow(employee.uid)
                          .toggleSelected(Boolean(value))
                      }
                    />
                    Pilih {employee.fullName}
                  </label>
                  <div className='flex justify-between gap-3'>
                    <div>
                      <Link
                        className='font-semibold hover:underline'
                        to='/karyawan/data-karyawan/$employeeUid'
                        params={{ employeeUid: employee.uid }}
                        search={{ returnTo }}
                      >
                        {employee.fullName}
                      </Link>
                      <p className='text-[11px] leading-3 text-muted-foreground'>
                        {employee.employeeNumber} ·{' '}
                        {employee.position ?? 'Belum ada jabatan'}
                      </p>
                    </div>
                    <Badge
                      variant={employeeStatusBadgeVariant(
                        employee.employeeStatus
                      )}
                      className={employeeStatusBadgeClassName(
                        employee.employeeStatus
                      )}
                    >
                      {statusLabel(employee.employeeStatus)}
                    </Badge>
                    {employee.isPocokan && (
                      <Badge variant='secondary'>Pocokan</Badge>
                    )}
                    {employee.assistance && (
                      <Badge variant='outline'>
                        Perbantuan {employee.assistance.hostSite}
                      </Badge>
                    )}
                  </div>
                  {employee.contractSummary && (
                    <div className='mt-2 text-xs'>
                      <p className='font-medium'>
                        <Button
                          type='button'
                          variant='link'
                          className='h-auto p-0 text-left text-xs font-medium whitespace-normal'
                          onClick={() => onViewContract?.(employee)}
                        >
                          {employee.contractSummary.contractNumber}
                        </Button>
                      </p>
                      <p className='text-[11px] text-muted-foreground'>
                        {statusLabel(employee.contractSummary.contractType)} ·{' '}
                        {formatDate(employee.contractSummary.startDate)} –{' '}
                        {employee.contractSummary.endDate
                          ? formatDate(employee.contractSummary.endDate)
                          : 'Tanpa akhir'}
                      </p>
                    </div>
                  )}
                  <div className='mt-3 flex items-center justify-between gap-2 text-sm'>
                    <div>
                      <p>
                        {employee.site} · {statusLabel(employee.employeeType)}
                      </p>
                      <p className='text-xs text-muted-foreground'>
                        Join Date: {formatDate(employee.joinDate)}
                      </p>
                    </div>
                    <div className='flex gap-2'>
                      <Button size='sm' variant='outline' asChild>
                        <Link
                          to='/karyawan/data-karyawan/$employeeUid'
                          params={{ employeeUid: employee.uid }}
                          search={{ returnTo }}
                        >
                          <Eye /> Detail
                        </Link>
                      </Button>
                      <Button
                        size='sm'
                        variant='outline'
                        onClick={() => onEdit(employee)}
                      >
                        <Pencil /> Ubah
                      </Button>
                      {onboardingByEmployeeUid?.get(employee.uid)
                        ?.canContinue && (
                        <Button
                          size='icon'
                          variant='outline'
                          aria-label={`Lanjutkan onboarding ${employee.fullName}`}
                          onClick={() => {
                            const item = onboardingByEmployeeUid.get(
                              employee.uid
                            )
                            if (item) onContinueOnboarding?.(item)
                          }}
                        >
                          <ArrowRightCircle />
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          <DataTablePagination
            table={table}
            summary={
              <>
                Menampilkan{' '}
                {data.total ? (data.page - 1) * data.pageSize + 1 : 0}–
                {Math.min(data.page * data.pageSize, data.total)} dari{' '}
                {data.total} data.
              </>
            }
          />
        </>
      )}
    </div>
  )
}
