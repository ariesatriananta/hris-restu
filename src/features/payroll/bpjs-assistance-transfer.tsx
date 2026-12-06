import { useState } from 'react'
import { isAxiosError } from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { apiClient } from '@/lib/api-client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'

type Candidate = {
  employeeUid: string
  fullName: string
  homeSite: string
  contributionMonth: string
  amount: string
  authorized: boolean
  canTransfer: boolean
  blockedReason: string | null
}
const amount = (value: string) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value))

export function BpjsAssistanceTransfer({
  periodUid,
  runUid,
  canCalculate,
}: {
  periodUid: string
  runUid: string
  canCalculate: boolean
}) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<Candidate | null>(null)
  const candidates = useQuery({
    queryKey: ['payroll-periods', periodUid, 'bpjs-transfers', runUid],
    queryFn: async () =>
      (
        await apiClient.get<{ data: Candidate[] }>(
          `/payroll/periods/${periodUid}/bpjs-transfers`
        )
      ).data.data,
  })
  const transfer = useMutation({
    mutationFn: async (employeeUid: string) =>
      apiClient.post<{ data: { homeRequiresRecalculation: boolean } }>(
        `/payroll/periods/${periodUid}/bpjs-transfers/${employeeUid}`,
        { confirmed: true }
      ),
    onSuccess: async (response) => {
      setSelected(null)
      toast.success(
        response.data.data.homeRequiresRecalculation
          ? 'BPJS dialihkan. Hitung ulang payroll asal dan tujuan.'
          : 'BPJS dialihkan. Hitung ulang payroll ini.'
      )
      await queryClient.invalidateQueries({ queryKey: ['payroll-periods'] })
    },
    onError: (error) =>
      toast.error(
        isAxiosError(error)
          ? (error.response?.data?.message ?? 'Pengalihan BPJS gagal.')
          : 'Pengalihan BPJS gagal.'
      ),
  })
  if (candidates.isError)
    return (
      <div className='rounded-lg border p-3 text-sm'>
        Pemeriksaan BPJS perbantuan gagal.{' '}
        <Button variant='link' onClick={() => void candidates.refetch()}>
          Coba lagi
        </Button>
      </div>
    )
  if (!candidates.data?.length) return null
  return (
    <section className='space-y-3 rounded-lg border p-4'>
      <h3 className='font-semibold'>BPJS karyawan perbantuan</h3>
      {candidates.data.map((item) => (
        <div
          key={item.employeeUid}
          className='flex flex-wrap items-center justify-between gap-2 text-sm'
        >
          <div>
            <p className='font-medium'>{item.fullName}</p>
            <p className='text-muted-foreground'>
              Dasar {item.homeSite} · {amount(item.amount)} ·{' '}
              {item.contributionMonth}
            </p>
            {item.blockedReason && (
              <p className='text-xs text-muted-foreground'>
                {item.blockedReason}
              </p>
            )}
          </div>
          {item.authorized ? (
            <Badge variant='secondary'>Dialihkan ke payroll ini</Badge>
          ) : canCalculate && item.canTransfer ? (
            <Button
              size='sm'
              variant='outline'
              onClick={() => setSelected(item)}
            >
              Alihkan ke payroll ini
            </Button>
          ) : null}
        </div>
      ))}
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!transfer.isPending && !open) setSelected(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alihkan potongan BPJS?</DialogTitle>
            <DialogDescription>
              {selected?.fullName} · {selected && amount(selected.amount)}.
              Dasar perhitungan tetap {selected?.homeSite}. Potongan bulan ini
              hanya dilakukan sekali.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant='outline'
              disabled={transfer.isPending}
              onClick={() => setSelected(null)}
            >
              Batal
            </Button>
            <Button
              disabled={transfer.isPending}
              onClick={() => selected && transfer.mutate(selected.employeeUid)}
            >
              {transfer.isPending ? 'Menyimpan…' : 'Alihkan BPJS'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
