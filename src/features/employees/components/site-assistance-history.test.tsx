import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import type { Employee } from '../domain'
import { SiteAssistanceHistory } from './site-assistance-history'

const mocks = vi.hoisted(() => ({ save: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: mocks.error } }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => ({}) }))
vi.mock('@/features/auth/permissions', () => ({ hasPermission: () => true }))
vi.mock('@/features/employees/data/site-assistances', async (original) => ({
  ...(await original<typeof import('../data/site-assistances')>()),
  useSaveSiteAssistance: () => ({ mutateAsync: mocks.save, isPending: false }),
  useSiteAssistances: () => ({
    data: {
      items: [
        {
          uid: 'assistance',
          homeSite: 'SEMARANG',
          hostSite: 'JEPARA',
          effectiveFrom: '2027-01-04',
          effectiveTo: null,
          status: 'ACTIVE',
        },
      ],
    },
  }),
}))
vi.mock('@/components/date-picker', () => ({
  DatePicker: ({
    id,
    onSelect,
  }: {
    id: string
    onSelect: (date?: Date) => void
  }) => (
    <input
      id={id}
      type='date'
      onChange={(event) =>
        onSelect(
          event.target.value
            ? new Date(`${event.target.value}T00:00:00`)
            : undefined
        )
      }
    />
  ),
}))
beforeEach(() => {
  vi.clearAllMocks()
  mocks.save.mockResolvedValue({})
})
const employee = {
  uid: 'employee',
  fullName: 'Karyawan Fiktif',
  site: 'SEMARANG',
  employeeType: 'BORONGAN',
  employeeStatus: 'ACTIVE',
} as Employee

describe('Akhiri perbantuan', () => {
  it('mengirim hari terakhir tujuan sesuai input dan menutup dialog setelah berhasil', async () => {
    const screen = await render(<SiteAssistanceHistory employee={employee} />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Akhiri', exact: true })
    )
    await userEvent.fill(
      screen.getByLabelText('Hari terakhir di site tujuan'),
      '2027-01-10'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Simpan tanggal selesai' })
    )
    await expect.poll(() => mocks.save.mock.calls.length).toBe(1)
    expect(mocks.save.mock.calls[0][0]).toEqual({
      uid: 'assistance',
      action: 'end',
      effectiveTo: '2027-01-10',
    })
    await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument()
  })
  it('menahan perubahan ketika tanggal sudah dipakai transaksi', async () => {
    mocks.save.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        data: {
          message: 'Tanggal sudah memiliki absen, produksi, atau payroll.',
        },
      },
    })
    const screen = await render(<SiteAssistanceHistory employee={employee} />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Akhiri', exact: true })
    )
    await userEvent.fill(
      screen.getByLabelText('Hari terakhir di site tujuan'),
      '2027-01-10'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Simpan tanggal selesai' })
    )
    await expect.poll(() => mocks.error.mock.calls.length).toBe(1)
    await expect.element(screen.getByRole('dialog')).toBeVisible()
    expect(mocks.error).toHaveBeenCalledWith(
      'Tanggal sudah memiliki absen, produksi, atau payroll.'
    )
  })
})
