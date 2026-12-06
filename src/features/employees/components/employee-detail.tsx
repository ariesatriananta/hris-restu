import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarClock,
  Contact,
  Download,
  ExternalLink,
  Eye,
  FilePlus2,
  ImageIcon,
  GitBranchPlus,
  IdCard,
  Pencil,
  LayoutDashboard,
  FileSignature,
  FileText,
  Plus,
  RefreshCcw,
  UserRoundPlus,
  Trash2,
} from 'lucide-react'
import { useAuthStore } from '@/stores/auth-store'
import {
  currentListReturnTo,
  returnToLabel,
  safeInternalReturnTo,
} from '@/lib/list-return-to'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DataTableActionButton } from '@/components/data-table'
import { Main } from '@/components/layout/main'
import { hasPermission } from '@/features/auth/permissions'
import {
  useContracts,
  useDocuments,
  useEmployee,
  useHistories,
  useScheduledMutations,
} from '../data/queries'
import type { EmployeeDocument } from '../domain'
import { educationLevelLabel } from '../education-level'
import { canPrepareScheduledPkwt } from '../scheduled-contract-transition'
import {
  contractStatusBadgeClassName,
  contractStatusBadgeVariant,
  employeeStatusBadgeClassName,
  employeeStatusBadgeVariant,
  formatDate,
  maskValue,
  statusLabel,
} from '../utils'
import { ContractDetailDrawer } from './contract-detail-drawer'
import {
  EmployeeProductionAssignments,
  EmployeeShiftAssignments,
} from './employee-assignment-tabs'
import { EmployeeCurrentSummary } from './employee-current-summary'
import { EmployeeDeleteAction } from './employee-delete-action'
import { EmployeeDocumentPreview } from './employee-document-preview'
import { EmployeeIdCard } from './id-card'
import { MutationDeleteDialog } from './mutation-delete-dialog'
import { MutationDetailDrawer } from './mutation-detail-drawer'
import { MutationDialog } from './mutation-dialog'
import { SiteAssistanceHistory } from './site-assistance-history'

export function EmployeeDetail({
  employeeUid,
  returnTo,
}: {
  employeeUid: string
  returnTo?: string
}) {
  const listReturnTo = safeInternalReturnTo(returnTo, '/karyawan/data-karyawan')
  const listReturnLabel = returnToLabel(listReturnTo, 'Data Karyawan')
  const detailReturnTo = currentListReturnTo()
  const employee = useEmployee(employeeUid)
  const histories = useHistories(employeeUid)
  const contracts = useContracts(employeeUid)
  const documents = useDocuments(employeeUid)
  const scheduledMutations = useScheduledMutations(employeeUid)
  const session = useAuthStore((state) => state.session)
  const [mutationOpen, setMutationOpen] = useState(false)
  const [selectedHistoryUid, setSelectedHistoryUid] = useState<string>()
  const [deleteHistoryUid, setDeleteHistoryUid] = useState<string>()
  const [selectedContractUid, setSelectedContractUid] = useState<string>()
  if (employee.isPending)
    return (
      <Main>
        <RecordSkeleton />
      </Main>
    )
  if (employee.isError)
    return (
      <Main>
        <h1 className='text-2xl font-bold'>Detail gagal dimuat</h1>
        <Retry onClick={() => employee.refetch()} />
      </Main>
    )
  if (!employee.data)
    return (
      <Main>
        <h1 className='text-2xl font-bold'>Karyawan tidak ditemukan</h1>
        <Button className='mt-4' asChild>
          <a href={listReturnTo}>Kembali ke {listReturnLabel}</a>
        </Button>
      </Main>
    )
  const data = employee.data
  const canViewShiftAssignments = hasPermission(
    session,
    'attendance.manage_shift'
  )
  const canViewProductionAssignments = hasPermission(session, 'production.view')
  return (
    <Main>
      <div className='mb-6'>
        <Button asChild variant='ghost' className='mb-3 -ml-3'>
          <a href={listReturnTo}>
            <ArrowLeft /> {listReturnLabel}
          </a>
        </Button>
        <div className='flex flex-col justify-between gap-4 sm:flex-row sm:items-start'>
          <div className='flex items-start gap-3'>
            {data.photo?.url || data.photo?.temporaryUrl ? (
              <img
                src={data.photo.url ?? data.photo.temporaryUrl}
                alt={`Foto ${data.fullName}`}
                className='size-14 rounded-full border object-cover'
              />
            ) : (
              <div className='flex size-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg font-bold text-primary'>
                {data.fullName
                  .split(' ')
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join('')}
              </div>
            )}
            <div>
              <div className='flex flex-wrap items-center gap-2'>
                <h1 className='text-2xl font-bold'>{data.fullName}</h1>
                <EmployeeStatusBadge status={data.employeeStatus} />
                {data.assistance && (
                  <Badge variant='outline'>
                    Perbantuan {data.assistance.hostSite}
                  </Badge>
                )}
              </div>
              <p className='text-muted-foreground'>
                {data.employeeNumber} · {data.barcode} · Site {data.site}
              </p>
            </div>
          </div>
          <div className='flex flex-wrap gap-2'>
            {data.employeeStatus === 'RESIGNED' &&
              !data.nextEmployeeUid &&
              hasPermission(session, 'employees.manage') && (
                <Button asChild className='font-semibold'>
                  <Link
                    to='/karyawan/tambah-karyawan'
                    search={{ rehireFrom: data.uid, returnTo: listReturnTo }}
                  >
                    <UserRoundPlus /> Daftarkan Masuk Kembali
                  </Link>
                </Button>
              )}
            <Button asChild variant='outline'>
              <Link
                to='/karyawan/ubah-karyawan/$employeeUid'
                params={{ employeeUid: data.uid }}
                search={{ returnTo: listReturnTo }}
              >
                <Pencil /> Ubah data
              </Link>
            </Button>
            <Button variant='outline' onClick={() => setMutationOpen(true)}>
              <GitBranchPlus /> Catat mutasi
            </Button>
            <Button asChild>
              <Link
                to='/karyawan/cetak-id-card'
                search={{ employeeUid: data.uid }}
              >
                ID Card
              </Link>
            </Button>
            {(session?.user.role === 'SUPER_ADMIN' ||
              session?.user.roles.includes('SUPER_ADMIN')) && (
              <EmployeeDeleteAction employee={data} returnTo={listReturnTo} />
            )}
          </div>
        </div>
        {(data.previousEmployeeUid || data.nextEmployeeUid) && (
          <div className='mt-4 flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-3 text-sm'>
            {data.previousEmployeeUid && (
              <Link
                to='/karyawan/data-karyawan/$employeeUid'
                params={{ employeeUid: data.previousEmployeeUid }}
                search={{ returnTo: listReturnTo }}
                className='font-medium text-primary underline underline-offset-4'
              >
                Periode sebelumnya: {data.previousEmployeeNumber}
              </Link>
            )}
            {data.nextEmployeeUid && (
              <Link
                to='/karyawan/data-karyawan/$employeeUid'
                params={{ employeeUid: data.nextEmployeeUid }}
                search={{ returnTo: listReturnTo }}
                className='font-medium text-primary underline underline-offset-4'
              >
                Sudah masuk kembali: {data.nextEmployeeNumber}
              </Link>
            )}
          </div>
        )}
      </div>
      <Tabs defaultValue='ringkasan'>
        <TabsList className='mb-5 h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl p-1'>
          <TabsTrigger value='ringkasan' className='h-10 flex-none gap-2 px-4'>
            <LayoutDashboard className='size-4' />
            Ringkasan
          </TabsTrigger>
          <TabsTrigger value='pribadi' className='h-10 flex-none gap-2 px-4'>
            <Contact className='size-4' />
            Data Pribadi
          </TabsTrigger>
          <TabsTrigger value='mutasi' className='h-10 flex-none gap-2 px-4'>
            <GitBranchPlus className='size-4' />
            Mutasi
          </TabsTrigger>
          <TabsTrigger value='kontrak' className='h-10 flex-none gap-2 px-4'>
            <FileSignature className='size-4' />
            Kontrak
          </TabsTrigger>
          {canViewShiftAssignments && (
            <TabsTrigger value='shift' className='h-10 flex-none gap-2 px-4'>
              <CalendarClock className='size-4' />
              Shift
            </TabsTrigger>
          )}
          {canViewProductionAssignments && (
            <TabsTrigger
              value='pekerjaan'
              className='h-10 flex-none gap-2 px-4'
            >
              <BriefcaseBusiness className='size-4' />
              Pekerjaan
            </TabsTrigger>
          )}
          <TabsTrigger value='dokumen' className='h-10 flex-none gap-2 px-4'>
            <FileText className='size-4' />
            Dokumen & ID Card
          </TabsTrigger>
        </TabsList>
        <TabsContent value='ringkasan'>
          <EmployeeCurrentSummary
            employee={data}
            contracts={contracts.data}
            contractsPending={contracts.isPending}
            contractsError={contracts.isError}
            documents={documents.data}
            documentsPending={documents.isPending}
            documentsError={documents.isError}
            canViewShiftAssignments={canViewShiftAssignments}
            canViewProductionAssignments={canViewProductionAssignments}
          />
          <SiteAssistanceHistory employee={data} />
        </TabsContent>
        <TabsContent value='pribadi'>
          <div className='space-y-6'>
            <div className='grid gap-4 md:grid-cols-2'>
              <InfoCard
                title='Identitas, domisili & kontak'
                rows={[
                  ['Nama panggilan', data.nickname],
                  ['Jenis kelamin', genderLabel(data.gender)],
                  [
                    'Tempat/tanggal lahir',
                    `${data.birthPlace ?? '—'} / ${formatDate(data.birthDate)}`,
                  ],
                  ['Status perkawinan', maritalStatusLabel(data.maritalStatus)],
                  ['Agama', data.religion],
                  [
                    'Pendidikan terakhir',
                    educationLevelLabel(data.educationLevel),
                  ],
                  ['Alamat', data.address],
                  ['RT/RW', data.rtrw],
                  ['Kelurahan', data.kelurahan],
                  ['Kecamatan', data.kecamatan],
                  ['Kota', data.city],
                  ['Provinsi', data.province],
                  ['Kode pos', data.postalCode],
                  ['Telepon', maskValue(data.phone)],
                  ['Email', data.email],
                ]}
              />
              <InfoCard
                title='Legal, bank & kontak darurat'
                rows={[
                  ['NIK', maskValue(data.nationalIdNumber)],
                  ['Kartu keluarga', maskValue(data.familyCardNumber)],
                  ['NPWP', maskValue(data.taxNumber)],
                  ['BPJS Kesehatan', maskValue(data.bpjsHealthNumber)],
                  [
                    'BPJS Ketenagakerjaan',
                    maskValue(data.bpjsEmploymentNumber),
                  ],
                  ['Bank', data.bankName],
                  ['Pemilik rekening', data.bankAccountName],
                  ['Rekening', maskValue(data.bankAccountNumber)],
                  ['Nama kontak darurat', data.emergencyContactName],
                  ['Hubungan kontak darurat', data.emergencyContactRelation],
                  ['Kontak darurat', maskValue(data.emergencyContactPhone)],
                ]}
              />
            </div>
            <section
              aria-labelledby='foto-identitas-title'
              className='space-y-3'
            >
              <div>
                <h2
                  id='foto-identitas-title'
                  className='flex items-center gap-2 text-base font-semibold'
                >
                  <ImageIcon className='size-5 text-primary' /> Foto Identitas
                </h2>
                <p className='mt-1 text-sm text-muted-foreground'>
                  Foto karyawan dan dokumen identitas utama.
                </p>
              </div>
              {documents.isPending ? (
                <RecordSkeleton />
              ) : documents.isError ? (
                <Retry onClick={() => documents.refetch()} />
              ) : (
                <div className='grid gap-4 lg:grid-cols-3'>
                  <IdentityPhotoCard
                    title='Foto Karyawan'
                    attachment={data.photo}
                    emptyText='Belum ada foto karyawan.'
                    employeeUid={data.uid}
                    returnTo={listReturnTo}
                  />
                  <IdentityPhotoCard
                    title='Foto KTP'
                    document={findIdentityDocument(documents.data, 'KTP')}
                    attachment={
                      findIdentityDocument(documents.data, 'KTP')?.file
                    }
                    emptyText='Belum ada foto KTP.'
                    employeeUid={data.uid}
                    returnTo={listReturnTo}
                  />
                  <IdentityPhotoCard
                    title='Foto KK'
                    document={findIdentityDocument(documents.data, 'KK')}
                    attachment={
                      findIdentityDocument(documents.data, 'KK')?.file
                    }
                    emptyText='Belum ada foto KK.'
                    employeeUid={data.uid}
                    returnTo={listReturnTo}
                  />
                </div>
              )}
            </section>
          </div>
        </TabsContent>
        <TabsContent value='mutasi'>
          <div className='space-y-4'>
            <Card>
              <CardHeader>
                <div className='flex justify-between gap-3'>
                  <CardTitle>Histori penempatan</CardTitle>
                  <Button size='sm' onClick={() => setMutationOpen(true)}>
                    <Plus /> Catat mutasi
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {histories.isPending ? (
                  <RecordSkeleton />
                ) : histories.isError ? (
                  <Retry onClick={() => histories.refetch()} />
                ) : !histories.data?.length ? (
                  <Empty text='Belum ada histori penempatan.' />
                ) : (
                  <div className='space-y-4'>
                    {histories.data.map((item) => (
                      <div
                        key={item.uid}
                        className='flex flex-wrap items-center justify-between gap-3 border-s-2 border-primary ps-4'
                      >
                        <div>
                          <div className='flex flex-wrap items-center gap-2'>
                            <p className='font-semibold'>
                              {item.site} · {item.position ?? 'Tanpa jabatan'}
                            </p>
                            <Badge variant='secondary'>
                              {statusLabel(item.changeType)}
                            </Badge>
                          </div>
                          <p className='text-sm text-muted-foreground'>
                            {formatDate(item.effectiveFrom)} —{' '}
                            {formatDate(item.effectiveTo)} ·{' '}
                            {item.reason ?? 'Tidak ada alasan'}
                          </p>
                        </div>
                        <div className='flex items-center gap-1'>
                          <Button
                            size='sm'
                            variant='outline'
                            onClick={() => setSelectedHistoryUid(item.uid)}
                          >
                            <Eye /> Detail
                          </Button>
                          {Boolean(item.canDelete) &&
                            hasPermission(session, 'employees.manage') && (
                              <DataTableActionButton
                                label={`Hapus mutasi ${data.fullName}`}
                                onClick={() => setDeleteHistoryUid(item.uid)}
                              >
                                <Trash2 className='text-destructive' />
                              </DataTableActionButton>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className='text-base'>Mutasi terjadwal</CardTitle>
              </CardHeader>
              <CardContent>
                {scheduledMutations.isPending ? (
                  <RecordSkeleton />
                ) : scheduledMutations.isError ? (
                  <Retry onClick={() => scheduledMutations.refetch()} />
                ) : scheduledMutations.data?.length ? (
                  <div className='space-y-2'>
                    {scheduledMutations.data.map((item) => (
                      <div
                        key={item.uid}
                        className='rounded-md border p-3 text-sm'
                      >
                        <div className='flex flex-wrap items-center justify-between gap-2'>
                          <span className='font-medium'>
                            {statusLabel(item.changeType)} ·{' '}
                            {formatDate(item.effectiveFrom)}
                          </span>
                          <Badge
                            variant={
                              item.status === 'FAILED'
                                ? 'destructive'
                                : 'secondary'
                            }
                          >
                            {statusLabel(item.status)}
                          </Badge>
                        </div>
                        <p className='mt-1 text-muted-foreground'>
                          {item.site} · {item.department ?? '—'} ·{' '}
                          {item.position ?? '—'}
                        </p>
                        {item.failureReason && (
                          <p className='mt-2 text-destructive'>
                            {item.failureReason}
                          </p>
                        )}
                        {data.employeeType === 'TRAINING' &&
                          canPrepareScheduledPkwt(item) && (
                            <Button
                              variant='outline'
                              size='sm'
                              className='mt-2'
                              asChild
                            >
                              <Link
                                to='/karyawan/pkwt/tambah'
                                search={{
                                  employeeUid,
                                  mutationUid: item.uid,
                                  returnTo: currentListReturnTo(),
                                }}
                              >
                                Siapkan PKWT
                              </Link>
                            </Button>
                          )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty text='Tidak ada mutasi terjadwal.' />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
        <TabsContent value='kontrak'>
          <Records
            title='Kontrak Karyawan'
            empty='Belum ada kontrak.'
            pending={contracts.isPending}
            error={contracts.isError}
            retry={() => contracts.refetch()}
            returnTo={detailReturnTo}
            add={{
              to: '/karyawan/pkwt/tambah',
              employeeUid: data.uid,
              label: 'Tambah Kontrak',
            }}
            items={contracts.data
              ?.slice()
              .sort((a, b) => b.sequenceNumber - a.sequenceNumber)
              .map((item) => ({
                actionLabel: item.contractNumber,
                label: item.contractNumber,
                content: (
                  <div className='min-w-0 flex-1'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span className='font-medium break-all'>
                        {item.contractNumber}
                      </span>
                      <Badge
                        variant={contractStatusBadgeVariant(item.status)}
                        className={contractStatusBadgeClassName(item.status)}
                      >
                        {statusLabel(item.status)}
                      </Badge>
                    </div>
                    <div className='mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground'>
                      <span>{item.contractType}</span>
                      <span aria-hidden='true'>·</span>
                      <span>
                        {formatDate(item.startDate)} —{' '}
                        {formatDate(item.endDate)}
                      </span>
                      <span aria-hidden='true'>·</span>
                      <span>Kontrak ke-{item.sequenceNumber}</span>
                    </div>
                  </div>
                ),
                edit: ['EXPIRED', 'TERMINATED', 'CANCELLED'].includes(
                  item.status
                )
                  ? undefined
                  : `/karyawan/pkwt/${item.uid}/ubah`,
                renew:
                  item.isLatestForEmployee &&
                  (item.status === 'EXPIRED' || item.isExpiringWithin7Days)
                    ? {
                        employeeUid: item.employeeUid,
                        contractUid: item.uid,
                      }
                    : undefined,
                onDetail: () => setSelectedContractUid(item.uid),
              }))}
          />
        </TabsContent>
        {canViewShiftAssignments && (
          <TabsContent value='shift'>
            <EmployeeShiftAssignments employee={data} />
          </TabsContent>
        )}
        {canViewProductionAssignments && (
          <TabsContent value='pekerjaan'>
            <EmployeeProductionAssignments employee={data} />
          </TabsContent>
        )}
        <TabsContent value='dokumen'>
          <div className='grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,420px)]'>
            <Records
              title='Dokumen karyawan'
              empty='Belum ada dokumen.'
              pending={documents.isPending}
              error={documents.isError}
              retry={() => documents.refetch()}
              returnTo={detailReturnTo}
              add={{
                to: '/karyawan/dokumen/tambah',
                employeeUid: data.uid,
                label: 'Tambah dokumen',
              }}
              items={documents.data?.map((item) => ({
                actionLabel: item.documentNumber ?? item.name,
                label: `${item.name} · ${statusLabel(item.status)} · ${item.externalUrl ? 'Google Drive' : (item.file?.originalName ?? '')}`,
                edit: `/karyawan/dokumen/${item.uid}/ubah`,
                actions: <EmployeeDocumentPreview document={item} />,
              }))}
            />
            <Card>
              <CardHeader>
                <div className='flex items-center gap-2'>
                  <IdCard className='size-5 text-primary' />
                  <CardTitle>ID Card</CardTitle>
                </div>
                <p className='text-sm text-muted-foreground'>
                  Pratinjau kartu identitas siap cetak untuk karyawan ini.
                </p>
              </CardHeader>
              <CardContent className='flex justify-center overflow-x-auto'>
                <EmployeeIdCard employee={data} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
      <MutationDialog
        employee={data}
        open={mutationOpen}
        onOpenChange={setMutationOpen}
      />
      <MutationDetailDrawer
        history={histories.data?.find(
          (item) => item.uid === selectedHistoryUid
        )}
        employee={{
          uid: data.uid,
          fullName: data.fullName,
          employeeNumber: data.employeeNumber,
        }}
        open={Boolean(selectedHistoryUid)}
        onOpenChange={(open) => {
          if (!open) setSelectedHistoryUid(undefined)
        }}
      />
      <MutationDeleteDialog
        history={histories.data?.find((item) => item.uid === deleteHistoryUid)}
        employeeName={data.fullName}
        open={Boolean(deleteHistoryUid)}
        onOpenChange={(open) => {
          if (!open) setDeleteHistoryUid(undefined)
        }}
      />
      <ContractDetailDrawer
        contract={contracts.data?.find(
          (item) => item.uid === selectedContractUid
        )}
        employee={{
          uid: data.uid,
          fullName: data.fullName,
          employeeNumber: data.employeeNumber,
        }}
        open={Boolean(selectedContractUid)}
        onOpenChange={(open) => {
          if (!open) setSelectedContractUid(undefined)
        }}
      />
    </Main>
  )
}
function InfoCard({
  title,
  rows,
}: {
  title: string
  rows: [string, ReactNode][]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className='text-base'>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className='grid gap-3 text-sm'>
          {rows.map(([label, value]) => (
            <div key={label} className='grid grid-cols-[140px_1fr] gap-3'>
              <dt className='text-muted-foreground'>{label}</dt>
              <dd className='font-medium'>{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

function EmployeeStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant={employeeStatusBadgeVariant(status)}
      className={employeeStatusBadgeClassName(status)}
    >
      {statusLabel(status)}
    </Badge>
  )
}

function Records({
  title,
  empty,
  items,
  pending,
  error,
  retry,
  returnTo,
  add,
}: {
  title: string
  empty: string
  items?: {
    label: string
    content?: ReactNode
    actions?: ReactNode
    actionLabel?: string
    edit?: string
    renew?: {
      employeeUid: string
      contractUid: string
    }
    file?: string
    onDetail?: () => void
  }[]
  pending: boolean
  error: boolean
  retry: () => void
  returnTo?: string
  add: {
    to: '/karyawan/pkwt/tambah' | '/karyawan/dokumen/tambah'
    employeeUid: string
    label: string
  }
}) {
  return (
    <Card>
      <CardHeader>
        <div className='flex items-center justify-between gap-3'>
          <CardTitle>{title}</CardTitle>
          <Button size='sm' asChild>
            <Link
              to={add.to}
              search={{ employeeUid: add.employeeUid, returnTo }}
            >
              <Plus /> {add.label}
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {pending ? (
          <RecordSkeleton />
        ) : error ? (
          <Retry onClick={retry} />
        ) : items?.length ? (
          <ul className='space-y-3'>
            {items.map((item) => (
              <li
                key={item.edit ?? item.label}
                className={
                  item.content
                    ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-muted/30'
                    : 'flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm'
                }
              >
                {item.content ?? <span>{item.label}</span>}
                <span
                  className={
                    item.content
                      ? 'flex shrink-0 items-center gap-1'
                      : 'flex gap-1'
                  }
                >
                  {item.actions}
                  {item.onDetail && (
                    <DataTableActionButton
                      onClick={item.onDetail}
                      label={`Lihat detail ${item.actionLabel ?? item.label}`}
                    >
                      <Eye />
                    </DataTableActionButton>
                  )}
                  {item.edit && (
                    <DataTableActionButton
                      label={`Ubah ${item.actionLabel ?? item.label}`}
                      asChild
                    >
                      <a href={withReturnTo(item.edit, returnTo)}>
                        <Pencil />
                      </a>
                    </DataTableActionButton>
                  )}
                  {item.renew && (
                    <DataTableActionButton
                      label={`Perpanjang kontrak ${item.actionLabel ?? item.label}`}
                      asChild
                    >
                      <Link
                        to='/karyawan/pkwt/tambah'
                        search={{
                          employeeUid: item.renew.employeeUid,
                          renewFromContractUid: item.renew.contractUid,
                          returnTo,
                        }}
                      >
                        <FilePlus2 />
                      </Link>
                    </DataTableActionButton>
                  )}
                  {item.file && !item.onDetail && (
                    <>
                      <Button size='sm' variant='ghost' asChild>
                        <a href={item.file} target='_blank' rel='noreferrer'>
                          <ExternalLink /> Buka file
                        </a>
                      </Button>
                      <Button size='sm' variant='ghost' asChild>
                        <a href={item.file} download>
                          <Download />
                        </a>
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text={empty} />
        )}
      </CardContent>
    </Card>
  )
}

function withReturnTo(href: string, returnTo?: string) {
  if (!returnTo) return href
  const separator = href.includes('?') ? '&' : '?'
  return `${href}${separator}returnTo=${encodeURIComponent(returnTo)}`
}

function RecordSkeleton() {
  return (
    <div className='space-y-3'>
      {[1, 2, 3].map((item) => (
        <Skeleton key={item} className='h-14 w-full' />
      ))}
    </div>
  )
}
function Retry({ onClick }: { onClick: () => void }) {
  return (
    <div className='py-6 text-sm'>
      <p>Data gagal dimuat.</p>
      <Button variant='outline' className='mt-3' onClick={onClick}>
        <RefreshCcw /> Coba lagi
      </Button>
    </div>
  )
}
function Empty({ text }: { text: string }) {
  return <p className='py-6 text-sm text-muted-foreground'>{text}</p>
}

function maritalStatusLabel(value?: string) {
  return (
    {
      BELUM_KAWIN: 'Belum Kawin',
      KAWIN: 'Kawin',
      CERAI_HIDUP: 'Cerai Hidup',
      CERAI_MATI: 'Cerai Mati',
      SINGLE: 'Belum menikah (legacy)',
      MARRIED: 'Menikah (legacy)',
      DIVORCED: 'Cerai (legacy)',
      WIDOWED: 'Duda/Janda (legacy)',
    }[value ?? ''] ?? undefined
  )
}

function genderLabel(value?: string) {
  return (
    {
      'LAKI-LAKI': 'Laki-laki',
      PEREMPUAN: 'Perempuan',
      MALE: 'Laki-laki (legacy)',
      FEMALE: 'Perempuan (legacy)',
    }[value ?? ''] ?? undefined
  )
}

function findIdentityDocument(
  documents: ReturnType<typeof useDocuments>['data'],
  type: 'KTP' | 'KK'
) {
  return documents?.find((document) => document.documentType === type)
}

function IdentityPhotoCard({
  title,
  attachment,
  emptyText,
  employeeUid,
  returnTo,
  document,
}: {
  title: string
  attachment?: { url?: string; mimeType: string; originalName: string }
  emptyText: string
  employeeUid: string
  returnTo?: string
  document?: EmployeeDocument
}) {
  const isImage = attachment?.mimeType.startsWith('image/')
  return (
    <Card className='overflow-hidden'>
      <CardHeader>
        <CardTitle className='text-base'>{title}</CardTitle>
      </CardHeader>
      <CardContent className='space-y-3'>
        <div className='aspect-[4/3] overflow-hidden rounded-md border bg-muted'>
          {attachment?.url && isImage ? (
            <img
              src={attachment.url}
              alt={title}
              className='size-full object-cover'
            />
          ) : (
            <div className='flex size-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground'>
              <ImageIcon className='size-8' />
              <span>
                {document?.externalUrl
                  ? 'Dokumen tersedia di Google Drive'
                  : attachment
                    ? attachment.originalName
                    : emptyText}
              </span>
            </div>
          )}
        </div>
        {document?.externalUrl ? (
          <EmployeeDocumentPreview document={document} />
        ) : attachment?.url ? (
          <Button asChild variant='outline' size='sm' className='w-full'>
            <a href={attachment.url} target='_blank' rel='noreferrer'>
              <ExternalLink /> Buka foto
            </a>
          </Button>
        ) : (
          <Button asChild variant='outline' size='sm' className='w-full'>
            <Link
              to='/karyawan/ubah-karyawan/$employeeUid'
              params={{ employeeUid }}
              search={{ returnTo }}
            >
              <Pencil /> Tambahkan dari form
            </Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
