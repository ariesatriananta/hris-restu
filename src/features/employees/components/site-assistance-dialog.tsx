import { useRef, useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DatePicker } from '@/components/date-picker'
import { assistanceError, parseDate } from '../data/site-assistance-utils'
import {
  useSaveSiteAssistance,
  useSiteAssistanceContext,
} from '../data/site-assistances'
import type { Employee } from '../domain'
import { formatDate } from '../utils'

export function SiteAssistanceDialog(props: {
  employees: Employee[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[90dvh] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>Perbantuan Site</DialogTitle>
          <DialogDescription>
            {props.employees.length === 1
              ? props.employees[0].fullName
              : `${props.employees.length} karyawan dipilih`}
          </DialogDescription>
        </DialogHeader>
        {props.open && <SiteAssistanceForm {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function SiteAssistanceForm({
  employees,
  onOpenChange,
}: {
  employees: Employee[]
  onOpenChange: (open: boolean) => void
}) {
  const context = useSiteAssistanceContext(true)
  const save = useSaveSiteAssistance()
  const submitting = useRef(false)
  const [hostSiteUid, setHost] = useState('')
  const [shiftUid, setShift] = useState('')
  const [sectionUid, setSection] = useState('')
  const [jobUid, setJob] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [workDays, setWorkDays] = useState([1, 2, 3, 4, 5])
  const [trainingRate, setTrainingRate] = useState('')
  const [notes, setNotes] = useState('')
  const homes = [...new Set(employees.map((employee) => employee.site))]
  const host = context.data?.sites.find((site) => site.uid === hostSiteUid)
  const hasTraining = employees.some(
    (employee) => employee.employeeType === 'TRAINING'
  )
  const selectClass = 'h-10 w-full rounded-md border bg-background px-3 text-sm'
  if (context.isPending) return <p role='status'>Memuat pilihan penugasan...</p>
  if (context.isError)
    return (
      <div role='alert'>
        Pilihan penugasan gagal dimuat.{' '}
        <Button variant='link' onClick={() => context.refetch()}>
          Coba lagi
        </Button>
      </div>
    )
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        if (submitting.current) return
        if (!from || !workDays.length || (to && to < from)) {
          toast.error(
            !from
              ? 'Tanggal mulai wajib diisi.'
              : !workDays.length
                ? 'Pilih hari kerja.'
                : 'Tanggal selesai tidak boleh sebelum mulai.'
          )
          return
        }
        submitting.current = true
        try {
          await save.mutateAsync({
            employeeUids: employees.map((employee) => employee.uid),
            hostSiteUid,
            shiftUid,
            productionModuleSectionUid: sectionUid,
            productionJobUid: jobUid,
            effectiveFrom: from,
            effectiveTo: to || null,
            workDays,
            trainingDailyRate: hasTraining ? Number(trainingRate) : undefined,
            notes: notes.trim() || undefined,
          })
          toast.success('Perbantuan tersimpan.')
          onOpenChange(false)
        } catch (error) {
          toast.error(assistanceError(error))
        } finally {
          submitting.current = false
        }
      }}
      className='space-y-4'
    >
      <label className='grid gap-1 text-sm'>
        Site tujuan
        <select
          required
          value={hostSiteUid}
          disabled={save.isPending}
          className={selectClass}
          onChange={(event) => {
            setHost(event.target.value)
            setShift('')
            setSection('')
          }}
        >
          <option value=''>Pilih site tujuan</option>
          {context.data?.sites
            .filter((site) => !homes.includes(site.code as Employee['site']))
            .map((site) => (
              <option key={site.uid} value={site.uid}>
                {site.name}
              </option>
            ))}
        </select>
      </label>
      <div className='grid gap-4 sm:grid-cols-2'>
        <label className='grid gap-1 text-sm' htmlFor='assistance-from'>
          Tanggal mulai
          <DatePicker
            id='assistance-from'
            disabled={save.isPending}
            selected={parseDate(from)}
            onSelect={(date) => setFrom(date ? format(date, 'yyyy-MM-dd') : '')}
          />
        </label>
        <label className='grid gap-1 text-sm' htmlFor='assistance-to'>
          Tanggal selesai (opsional)
          <DatePicker
            id='assistance-to'
            disabled={save.isPending}
            selected={parseDate(to)}
            placeholder='Sampai dikembalikan'
            onSelect={(date) => setTo(date ? format(date, 'yyyy-MM-dd') : '')}
          />
        </label>
      </div>
      <label className='grid gap-1 text-sm'>
        Shift tujuan
        <select
          required
          disabled={!hostSiteUid || save.isPending}
          value={shiftUid}
          className={selectClass}
          onChange={(event) => setShift(event.target.value)}
        >
          <option value=''>Pilih shift</option>
          {context.data?.shifts
            .filter((shift) => shift.hostSiteUid === hostSiteUid)
            .map((shift) => (
              <option key={shift.uid} value={shift.uid}>
                {shift.name}
              </option>
            ))}
        </select>
      </label>
      <fieldset className='space-y-2 text-sm'>
        <legend>Hari kerja</legend>
        <div className='flex flex-wrap gap-3'>
          {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(
            (day, index) => (
              <label key={day} className='flex items-center gap-1.5'>
                <Checkbox
                  checked={workDays.includes(index + 1)}
                  disabled={save.isPending}
                  onCheckedChange={(checked) =>
                    setWorkDays((current) =>
                      checked
                        ? [...current, index + 1].sort()
                        : current.filter((value) => value !== index + 1)
                    )
                  }
                />
                {day}
              </label>
            )
          )}
        </div>
      </fieldset>
      <label className='grid gap-1 text-sm'>
        Modul / bagian tujuan
        <select
          required
          disabled={!hostSiteUid || save.isPending}
          value={sectionUid}
          className={selectClass}
          onChange={(event) => setSection(event.target.value)}
        >
          <option value=''>Pilih modul / bagian</option>
          {context.data?.moduleSections
            .filter((section) => section.hostSiteUid === hostSiteUid)
            .map((section) => (
              <option key={section.uid} value={section.uid}>
                {section.moduleName} / {section.sectionName}
              </option>
            ))}
        </select>
      </label>
      <label className='grid gap-1 text-sm'>
        Pekerjaan tujuan
        <select
          required
          value={jobUid}
          disabled={save.isPending}
          className={selectClass}
          onChange={(event) => setJob(event.target.value)}
        >
          <option value=''>Pilih pekerjaan</option>
          {context.data?.jobs.map((job) => (
            <option key={job.uid} value={job.uid}>
              {job.name}
            </option>
          ))}
        </select>
      </label>
      {hasTraining && (
        <label className='grid gap-1 text-sm'>
          Upah harian Training (Rp)
          <Input
            type='number'
            min='1'
            step='0.01'
            required
            disabled={save.isPending}
            value={trainingRate}
            onChange={(event) => setTrainingRate(event.target.value)}
          />
        </label>
      )}
      <label className='grid gap-1 text-sm'>
        Catatan (opsional)
        <Input
          maxLength={500}
          disabled={save.isPending}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      {host && from && (
        <div className='rounded-md border bg-muted/40 p-3 text-sm'>
          <p className='font-medium'>
            {homes.join(', ')} → {host.name}
          </p>
          <p>
            {formatDate(from)} – {to ? formatDate(to) : 'Sampai dikembalikan'}
          </p>
          <p className='mt-1 text-xs text-muted-foreground'>
            Absen, produksi, dan payroll mengikuti site tujuan.
          </p>
        </div>
      )}
      <DialogFooter>
        <Button
          type='button'
          variant='outline'
          disabled={save.isPending}
          onClick={() => onOpenChange(false)}
        >
          Batal
        </Button>
        <Button type='submit' disabled={save.isPending}>
          {save.isPending ? 'Menyimpan...' : 'Simpan perbantuan'}
        </Button>
      </DialogFooter>
    </form>
  )
}
