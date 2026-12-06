import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import type { Employee } from '../domain'
import { SiteAssistanceDialog } from './site-assistance-dialog'

const mocks = vi.hoisted(() => ({ save: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: mocks.error } }))
vi.mock('@/features/employees/data/site-assistances', () => ({
  useSaveSiteAssistance: () => ({ mutateAsync: mocks.save, isPending: false }),
  useSiteAssistanceContext: () => ({
    data: {
      sites: [
        { uid: 'home', code: 'SEMARANG', name: 'Semarang' },
        { uid: 'host', code: 'JEPARA', name: 'Jepara' },
      ],
      shifts: [{ uid: 'shift', hostSiteUid: 'host', name: 'Shift tujuan' }],
      moduleSections: [
        {
          uid: 'section',
          hostSiteUid: 'host',
          moduleName: 'Modul tujuan',
          sectionName: 'Linting',
        },
      ],
      jobs: [{ uid: 'job', name: 'Pekerjaan tujuan' }],
    },
  }),
}))
vi.mock('@/components/date-picker', () => ({
  DatePicker: ({
    id,
    selected,
    onSelect,
  }: {
    id: string
    selected?: Date
    onSelect: (date?: Date) => void
  }) => (
    <input
      id={id}
      type='date'
      value={
        selected
          ? `${selected.getFullYear()}-${String(selected.getMonth() + 1).padStart(2, '0')}-${String(selected.getDate()).padStart(2, '0')}`
          : ''
      }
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

const employee = {
  uid: 'employee',
  fullName: 'Karyawan Fiktif',
  site: 'SEMARANG',
  employeeType: 'BORONGAN',
  employeeStatus: 'ACTIVE',
} as Employee
beforeEach(() => {
  vi.clearAllMocks()
  mocks.save.mockResolvedValue({})
})

async function fill(screen: Awaited<ReturnType<typeof render>>) {
  await userEvent.selectOptions(screen.getByLabelText('Site tujuan'), 'host')
  await userEvent.fill(screen.getByLabelText('Tanggal mulai'), '2026-12-04')
  await userEvent.selectOptions(screen.getByLabelText('Shift tujuan'), 'shift')
  await userEvent.selectOptions(
    screen.getByLabelText('Modul / bagian tujuan'),
    'section'
  )
  await userEvent.selectOptions(
    screen.getByLabelText('Pekerjaan tujuan'),
    'job'
  )
}

describe('Form perbantuan site', () => {
  it('menyimpan penugasan tanpa tanggal selesai dan mempertahankan identitas asal', async () => {
    const close = vi.fn()
    const screen = await render(
      <SiteAssistanceDialog employees={[employee]} open onOpenChange={close} />
    )
    await fill(screen)
    await userEvent.click(
      screen.getByRole('button', { name: 'Simpan perbantuan' })
    )
    await expect.poll(() => mocks.save.mock.calls.length).toBe(1)
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      employeeUids: ['employee'],
      effectiveFrom: '2026-12-04',
      effectiveTo: null,
      hostSiteUid: 'host',
      workDays: [1, 2, 3, 4, 5],
    })
    expect(employee.site).toBe('SEMARANG')
    expect(close).toHaveBeenCalledWith(false)
  })

  it('mengirim tarif Training tujuan dan mempertahankan form saat server menolak benturan', async () => {
    mocks.save.mockRejectedValueOnce({
      isAxiosError: true,
      response: { data: { message: 'Tanggal sudah memiliki absen.' } },
    })
    const close = vi.fn()
    const screen = await render(
      <SiteAssistanceDialog
        employees={[{ ...employee, employeeType: 'TRAINING' }]}
        open
        onOpenChange={close}
      />
    )
    await fill(screen)
    await userEvent.fill(
      screen.getByLabelText('Upah harian Training (Rp)'),
      '150000'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Simpan perbantuan' })
    )
    await expect.poll(() => mocks.error.mock.calls.length).toBe(1)
    expect(mocks.save.mock.calls[0][0].trainingDailyRate).toBe(150000)
    expect(close).not.toHaveBeenCalled()
    await expect
      .element(screen.getByLabelText('Tanggal mulai'))
      .toHaveValue('2026-12-04')
    expect(mocks.error).toHaveBeenCalledWith('Tanggal sudah memiliki absen.')
  })
})
