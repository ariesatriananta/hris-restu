import { Link } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowRightCircle, ClipboardPenLine, Eye, Pencil } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DataTableActionButton,
  DataTableColumnHeader,
} from '@/components/data-table'
import type { Employee, EmployeeOnboardingReadinessItem } from '../domain'
import {
  employeeStatusBadgeClassName,
  employeeStatusBadgeVariant,
  formatDate,
  statusLabel,
} from '../utils'

export function createEmployeeColumns(
  onEdit: (employee: Employee) => void,
  onCorrectRegistration: (employee: Employee) => void,
  returnTo?: string,
  onboardingByEmployeeUid = new Map<string, EmployeeOnboardingReadinessItem>(),
  onContinueOnboarding?: (item: EmployeeOnboardingReadinessItem) => void,
  onViewContract?: (employee: Employee) => void
): ColumnDef<Employee>[] {
  return [
    {
      accessorKey: 'fullName',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Karyawan' />
      ),
      cell: ({ row }) => (
        <div>
          <Link
            className='font-medium hover:underline'
            to='/karyawan/data-karyawan/$employeeUid'
            params={{ employeeUid: row.original.uid }}
            search={{ returnTo }}
          >
            {row.original.fullName}
          </Link>
          {row.original.isPocokan && (
            <Badge variant='secondary' className='ms-2'>
              Pocokan
            </Badge>
          )}
          {row.original.assistance && (
            <Badge variant='outline' className='ms-2'>
              Perbantuan {row.original.assistance.hostSite}
            </Badge>
          )}
          <p className='text-[11px] leading-3 text-muted-foreground'>
            {row.original.employeeNumber} · {row.original.barcode}
          </p>
        </div>
      ),
      meta: {
        label: 'Karyawan',
      },
    },
    {
      accessorKey: 'site',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Site' />
      ),
      filterFn: (row, id, value: string[]) => value.includes(row.getValue(id)),
      meta: {
        label: 'Site',
      },
    },
    {
      accessorKey: 'employeeType',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Jenis & Jabatan' />
      ),
      cell: ({ row }) => (
        <div>
          <p className='font-medium'>
            {statusLabel(row.original.employeeType)}
          </p>
          <p className='text-[11px] leading-3 text-muted-foreground'>
            {row.original.position || '-'}
          </p>
        </div>
      ),
      filterFn: (row, id, value: string[]) => value.includes(row.getValue(id)),
      meta: {
        label: 'Jenis & Jabatan',
      },
    },
    {
      id: 'productionArea',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Bagian Produksi' />
      ),
      cell: ({ row }) => (
        <div>
          <p className='font-medium'>{row.original.productionModule || '-'}</p>
          <p className='text-[11px] leading-3 text-muted-foreground'>
            {row.original.productionSection || '-'}
          </p>
        </div>
      ),
      meta: {
        label: 'Bagian Produksi',
      },
    },
    {
      accessorKey: 'joinDate',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Join Date' />
      ),
      cell: ({ row }) => (
        <span className='whitespace-nowrap tabular-nums'>
          {formatDate(row.original.joinDate)}
        </span>
      ),
      meta: {
        label: 'Join Date',
      },
    },
    {
      accessorKey: 'employeeStatus',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Status' />
      ),
      cell: ({ row }) => (
        <Badge
          variant={employeeStatusBadgeVariant(row.original.employeeStatus)}
          className={employeeStatusBadgeClassName(row.original.employeeStatus)}
        >
          {statusLabel(row.original.employeeStatus)}
        </Badge>
      ),
      filterFn: (row, id, value: string[]) => value.includes(row.getValue(id)),
      meta: {
        label: 'Status',
      },
    },
    {
      id: 'contractSummary',
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title='Kontrak' />
      ),
      enableSorting: false,
      cell: ({ row }) => {
        const contract = row.original.contractSummary
        if (!contract)
          return (
            <span className='text-muted-foreground'>Belum ada kontrak</span>
          )
        return (
          <div>
            <Button
              type='button'
              variant='link'
              className='h-auto p-0 text-left text-xs font-medium whitespace-normal'
              onClick={() => onViewContract?.(row.original)}
            >
              {contract.contractNumber}
            </Button>
            <p className='text-[11px] leading-3 whitespace-nowrap text-muted-foreground'>
              {statusLabel(contract.contractType)} ·{' '}
              {formatDate(contract.startDate)} –{' '}
              {contract.endDate ? formatDate(contract.endDate) : 'Tanpa akhir'}
            </p>
          </div>
        )
      },
      meta: { label: 'Kontrak' },
    },
    {
      id: 'actions',
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => (
        <div className='flex justify-end gap-1'>
          <DataTableActionButton
            label={`Detail ${row.original.fullName}`}
            asChild
          >
            <Link
              to='/karyawan/data-karyawan/$employeeUid'
              params={{ employeeUid: row.original.uid }}
              search={{ returnTo }}
            >
              <Eye />
            </Link>
          </DataTableActionButton>
          <DataTableActionButton
            label={`Ubah data ${row.original.fullName}`}
            onClick={() => onEdit(row.original)}
          >
            <Pencil />
          </DataTableActionButton>
          {row.original.canCorrectRegistration && (
            <DataTableActionButton
              label={`Koreksi data registrasi ${row.original.fullName}`}
              onClick={() => onCorrectRegistration(row.original)}
            >
              <ClipboardPenLine />
            </DataTableActionButton>
          )}
          {onboardingByEmployeeUid.get(row.original.uid)?.canContinue && (
            <DataTableActionButton
              label={`Lanjutkan onboarding ${row.original.fullName}`}
              onClick={() => {
                const item = onboardingByEmployeeUid.get(row.original.uid)
                if (item) onContinueOnboarding?.(item)
              }}
            >
              <ArrowRightCircle />
            </DataTableActionButton>
          )}
        </div>
      ),
    },
  ]
}
