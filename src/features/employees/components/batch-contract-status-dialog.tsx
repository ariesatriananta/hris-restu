import { useState } from 'react'
import { isAxiosError } from 'axios'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DatePicker } from '@/components/date-picker'
import {
  type BatchContractStatusItem,
  type BatchContractStatusPreview,
  useApplyBatchContractStatus,
  usePreviewBatchContractStatus,
} from '../data/batch-contract-status'
import type { EmployeeContract } from '../domain'
import { statusLabel } from '../utils'

export function BatchContractStatusDialog({
  contracts,
  onClose,
  onSaved,
}: {
  contracts: EmployeeContract[]
  onClose: () => void
  onSaved: () => void
}) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const [defaults, setDefaults] = useState({
    action: 'RESIGN' as BatchContractStatusItem['action'],
    effectiveDate: today,
    reason: '',
  })
  const [items, setItems] = useState<BatchContractStatusItem[]>(() =>
    contracts.map((contract) => ({
      contractUid: contract.uid,
      action: 'RESIGN',
      effectiveDate: today,
      reason: '',
    }))
  )
  const [preview, setPreview] = useState<BatchContractStatusPreview>()
  const [confirm, setConfirm] = useState(false)
  const previewMutation = usePreviewBatchContractStatus()
  const apply = useApplyBatchContractStatus()
  const busy = previewMutation.isPending || apply.isPending
  const change = (next: BatchContractStatusItem[]) => {
    setItems(next)
    setPreview(undefined)
  }
  const update = (uid: string, patch: Partial<BatchContractStatusItem>) =>
    change(
      items.map((item) =>
        item.contractUid === uid ? { ...item, ...patch } : item
      )
    )
  const review = async () => {
    if (!items.length) return toast.error('Pilih minimal satu karyawan.')
    if (items.some((item) => !item.effectiveDate || !item.reason.trim()))
      return toast.error(
        'Tanggal efektif dan alasan wajib diisi untuk setiap karyawan.'
      )
    try {
      setPreview(await previewMutation.mutateAsync(items))
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }
  const submit = async () => {
    if (!preview?.canSubmit || apply.isPending) return
    try {
      const result = await apply.mutateAsync(items)
      const scheduled = result.processed.filter(
        (item) => item.status === 'SCHEDULED'
      ).length
      toast.success(
        `${result.processed.length - scheduled} karyawan diproses, ${scheduled} dijadwalkan.`
      )
      onSaved()
      onClose()
    } catch (error) {
      toast.error(errorMessage(error))
      setConfirm(false)
      setPreview(undefined)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent className='max-h-[90svh] overflow-y-auto sm:max-w-5xl'>
        <DialogHeader>
          <DialogTitle>Resign / PHK Multiple</DialogTitle>
          <DialogDescription>
            Maksimal 50 karyawan. Tanggal hari ini diterapkan langsung; tanggal
            mendatang dijadwalkan. Resign mengubah status menjadi Resign,
            PHK/terminasi menjadi Tidak Aktif. Semua baris harus valid sebelum
            disimpan.
          </DialogDescription>
        </DialogHeader>
        <fieldset
          disabled={busy}
          className='grid min-w-0 gap-4 disabled:opacity-70'
        >
          <div className='grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-2'>
            <label className='grid gap-1 text-sm'>
              Aksi untuk semua
              <ActionSelect
                value={defaults.action}
                onChange={(action) => setDefaults({ ...defaults, action })}
                label='Aksi untuk semua'
              />
            </label>
            <label className='grid gap-1 text-sm'>
              Tanggal efektif untuk semua
              <DatePicker
                selected={asDate(defaults.effectiveDate)}
                onSelect={(date) =>
                  setDefaults({ ...defaults, effectiveDate: asInput(date) })
                }
              />
            </label>
            <label className='grid gap-1 text-sm sm:col-span-2'>
              Alasan untuk semua
              <Textarea
                maxLength={500}
                value={defaults.reason}
                onChange={(event) =>
                  setDefaults({ ...defaults, reason: event.target.value })
                }
              />
            </label>
            <Button
              type='button'
              variant='outline'
              className='justify-self-start'
              onClick={() =>
                change(items.map((item) => ({ ...item, ...defaults })))
              }
            >
              Terapkan ke semua baris
            </Button>
          </div>
          <div className='overflow-x-auto rounded-md border'>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Karyawan / kontrak</TableHead>
                  <TableHead>Aksi</TableHead>
                  <TableHead>Tanggal efektif</TableHead>
                  <TableHead>Alasan</TableHead>
                  <TableHead>Validasi</TableHead>
                  <TableHead>
                    <span className='sr-only'>Hapus baris</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const contract = contracts.find(
                    (entry) => entry.uid === item.contractUid
                  )!
                  const check = preview?.items.find(
                    (entry) => entry.contractUid === item.contractUid
                  )
                  return (
                    <TableRow key={item.contractUid}>
                      <TableCell className='min-w-44'>
                        <div className='font-medium'>
                          {contract.employeeName ?? contract.employeeUid}
                        </div>
                        <div className='text-xs text-muted-foreground'>
                          {contract.contractNumber} ·{' '}
                          {statusLabel(contract.status)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <ActionSelect
                          label={`Aksi ${contract.contractNumber}`}
                          value={item.action}
                          onChange={(action) =>
                            update(item.contractUid, { action })
                          }
                        />
                      </TableCell>
                      <TableCell className='min-w-44'>
                        <DatePicker
                          selected={asDate(item.effectiveDate)}
                          onSelect={(date) =>
                            update(item.contractUid, {
                              effectiveDate: asInput(date),
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          aria-label={`Alasan ${contract.contractNumber}`}
                          className='min-w-52'
                          maxLength={500}
                          value={item.reason}
                          onChange={(event) =>
                            update(item.contractUid, {
                              reason: event.target.value,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell className='min-w-48 text-xs'>
                        {check ? (
                          check.valid ? (
                            <span className='text-positive'>
                              {check.mode === 'SCHEDULED'
                                ? 'Siap dijadwalkan'
                                : 'Siap diproses'}
                            </span>
                          ) : (
                            <span role='alert' className='text-destructive'>
                              {check.error ?? 'Baris tidak valid.'}
                            </span>
                          )
                        ) : (
                          <span className='text-muted-foreground'>
                            Belum ditinjau
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          type='button'
                          variant='ghost'
                          size='icon'
                          aria-label={`Hapus ${contract.contractNumber} dari batch`}
                          onClick={() =>
                            change(
                              items.filter(
                                (entry) =>
                                  entry.contractUid !== item.contractUid
                              )
                            )
                          }
                        >
                          <Trash2 className='size-4' />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {preview && (
            <p
              role='status'
              className={
                preview.canSubmit
                  ? 'text-sm text-positive'
                  : 'text-sm text-destructive'
              }
            >
              {preview.canSubmit
                ? 'Seluruh baris valid. Data akan diperiksa kembali saat disimpan.'
                : 'Batch belum dapat disimpan. Perbaiki atau keluarkan baris yang tidak valid, lalu tinjau kembali.'}
            </p>
          )}
          <div className='flex flex-wrap justify-end gap-2'>
            <Button type='button' variant='outline' onClick={onClose}>
              Batal
            </Button>
            <Button
              type='button'
              variant='outline'
              disabled={!items.length}
              onClick={() => void review()}
            >
              {previewMutation.isPending ? 'Memeriksa...' : 'Tinjau batch'}
            </Button>
            <Button
              type='button'
              variant='destructive'
              disabled={!preview?.canSubmit || !items.length}
              onClick={() => setConfirm(true)}
            >
              Konfirmasi batch
            </Button>
          </div>
        </fieldset>
        <ConfirmDialog
          open={confirm}
          onOpenChange={(open) => {
            if (!apply.isPending) setConfirm(open)
          }}
          title='Simpan Resign / PHK Multiple?'
          desc={
            <p>
              {items.filter((item) => item.action === 'RESIGN').length} resign
              dan {items.filter((item) => item.action === 'TERMINATE').length}{' '}
              PHK/terminasi. Tanggal mendatang dijadwalkan. Jika satu baris
              gagal, seluruh batch dibatalkan.
            </p>
          }
          destructive
          isLoading={apply.isPending}
          cancelBtnText='Kembali periksa'
          confirmText='Simpan seluruh batch'
          handleConfirm={() => void submit()}
        />
      </DialogContent>
    </Dialog>
  )
}

function ActionSelect({
  value,
  onChange,
  label,
}: {
  value: BatchContractStatusItem['action']
  onChange: (value: BatchContractStatusItem['action']) => void
  label: string
}) {
  return (
    <select
      aria-label={label}
      className='h-9 min-w-32 rounded-md border bg-background px-3 text-sm'
      value={value}
      onChange={(event) =>
        onChange(event.target.value as BatchContractStatusItem['action'])
      }
    >
      <option value='RESIGN'>Resign</option>
      <option value='TERMINATE'>PHK / Terminasi</option>
    </select>
  )
}
function asDate(value: string) {
  return value ? new Date(`${value}T00:00:00`) : undefined
}
function asInput(value?: Date) {
  return value
    ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
    : ''
}
function errorMessage(error: unknown) {
  return isAxiosError<{ message?: string }>(error)
    ? (error.response?.data?.message ?? 'Batch gagal diproses.')
    : 'Batch gagal diproses.'
}
