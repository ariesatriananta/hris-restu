import { useState } from 'react'
import { format } from 'date-fns'
import { ArrowRightLeft, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth-store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { DatePicker } from '@/components/date-picker'
import { hasPermission } from '@/features/auth/permissions'
import { assistanceError, parseDate } from '../data/site-assistance-utils'
import {
  canAssignSiteAssistance,
  siteAssistanceState,
  useSaveSiteAssistance,
  useSiteAssistances,
  type SiteAssistance,
} from '../data/site-assistances'
import type { Employee } from '../domain'
import { formatDate } from '../utils'
import { SiteAssistanceDialog } from './site-assistance-dialog'

export function SiteAssistanceHistory({ employee }: { employee: Employee }) {
  const session = useAuthStore((state) => state.session)
  const canManage = hasPermission(session, 'employees.manage')
  const list = useSiteAssistances(employee.uid, 1, canManage)
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<{
    item: SiteAssistance
    type: 'end' | 'cancel'
  }>()
  const [endDate, setEndDate] = useState('')
  const save = useSaveSiteAssistance()
  if (!canManage) return null
  const change = async () => {
    if (!action || save.isPending) return
    if (
      action.type === 'end' &&
      (!endDate || endDate < action.item.effectiveFrom)
    ) {
      toast.error('Pilih hari terakhir yang tidak sebelum tanggal mulai.')
      return
    }
    try {
      await save.mutateAsync(
        action.type === 'end'
          ? { uid: action.item.uid, action: 'end', effectiveTo: endDate }
          : { uid: action.item.uid, action: 'cancel' }
      )
      toast.success(
        action.type === 'end'
          ? 'Tanggal selesai tersimpan.'
          : 'Perbantuan dibatalkan.'
      )
      setAction(undefined)
    } catch (error) {
      toast.error(assistanceError(error))
    }
  }
  return (
    <>
      <Card className='mt-4'>
        <CardHeader className='flex flex-row items-center justify-between gap-2'>
          <CardTitle className='flex items-center gap-2 text-base'>
            <ArrowRightLeft className='size-4' /> Perbantuan Site
          </CardTitle>
          {canAssignSiteAssistance(employee) && (
            <Button size='sm' variant='outline' onClick={() => setOpen(true)}>
              <Plus /> Tambah
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {list.isPending ? (
            <p role='status' className='text-sm'>
              Memuat perbantuan...
            </p>
          ) : list.isError ? (
            <p role='alert' className='text-sm'>
              Perbantuan gagal dimuat.{' '}
              <Button variant='link' onClick={() => list.refetch()}>
                Coba lagi
              </Button>
            </p>
          ) : !list.data?.items.length ? (
            <p className='text-sm text-muted-foreground'>
              Belum ada perbantuan.
            </p>
          ) : (
            <ul className='divide-y'>
              {list.data.items.map((item) => {
                const state = siteAssistanceState(item)
                const changeable = state === 'Aktif' || state === 'Terjadwal'
                return (
                  <li
                    key={item.uid}
                    className='flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0'
                  >
                    <div className='space-y-1 text-sm'>
                      <p className='flex flex-wrap items-center gap-2 font-medium'>
                        {item.homeSite} → {item.hostSite}{' '}
                        <Badge
                          variant={state === 'Aktif' ? 'default' : 'secondary'}
                        >
                          {state}
                        </Badge>
                      </p>
                      <p>
                        {formatDate(item.effectiveFrom)} –{' '}
                        {item.effectiveTo
                          ? formatDate(item.effectiveTo)
                          : 'Sampai dikembalikan'}
                      </p>
                      <p className='text-xs text-muted-foreground'>
                        {[
                          item.shiftName,
                          item.moduleName,
                          item.sectionName,
                          item.jobName,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    {changeable && (
                      <div className='flex gap-2'>
                        <Button
                          size='sm'
                          variant='outline'
                          onClick={() => {
                            setEndDate(item.effectiveTo ?? '')
                            setAction({ item, type: 'end' })
                          }}
                        >
                          Akhiri
                        </Button>
                        <Button
                          size='sm'
                          variant='ghost'
                          onClick={() => setAction({ item, type: 'cancel' })}
                        >
                          Batalkan
                        </Button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <SiteAssistanceDialog
        employees={[employee]}
        open={open}
        onOpenChange={setOpen}
      />
      <Dialog
        open={action?.type === 'end'}
        onOpenChange={(value) => {
          if (!value && !save.isPending) setAction(undefined)
        }}
      >
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Akhiri Perbantuan</DialogTitle>
            <DialogDescription>
              Pilih hari terakhir bekerja di {action?.item.hostSite}.
            </DialogDescription>
          </DialogHeader>
          <label className='grid gap-1 text-sm' htmlFor='assistance-end-date'>
            Hari terakhir di site tujuan
            <DatePicker
              id='assistance-end-date'
              selected={parseDate(endDate)}
              onSelect={(date) =>
                setEndDate(date ? format(date, 'yyyy-MM-dd') : '')
              }
              disabled={save.isPending}
            />
          </label>
          <p className='text-xs text-muted-foreground'>
            Hari berikutnya kembali mengikuti site asal.
          </p>
          <DialogFooter>
            <Button
              variant='outline'
              disabled={save.isPending}
              onClick={() => setAction(undefined)}
            >
              Batal
            </Button>
            <Button disabled={save.isPending || !endDate} onClick={change}>
              {save.isPending ? 'Menyimpan...' : 'Simpan tanggal selesai'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={action?.type === 'cancel'}
        onOpenChange={(value) => {
          if (!value && !save.isPending) setAction(undefined)
        }}
        title='Batalkan perbantuan?'
        desc={`${action?.item.homeSite ?? ''} → ${action?.item.hostSite ?? ''}`}
        confirmText='Batalkan perbantuan'
        cancelBtnText='Kembali'
        destructive
        isLoading={save.isPending}
        handleConfirm={change}
      />
    </>
  )
}
