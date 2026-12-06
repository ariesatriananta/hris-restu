import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { apiClient } from '@/lib/api-client'
import type { Employee, EmployeeInput } from '../domain'
import { EmployeeRehirePage } from './employee-rehire-page'
import type { EmployeeFiles } from './employee-registration-save'

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  Link: ({ children }: PropsWithChildren) => <span>{children}</span>,
}))
const input: EmployeeInput = {
  fullName: 'KARYAWAN UJI',
  employeeType: 'BORONGAN',
  employeeStatus: 'INACTIVE',
  site: 'JEPARA',
  gender: 'PEREMPUAN',
  educationLevel: 'SENIOR_SECONDARY',
  joinDate: '2026-12-07',
}
const source: Employee = {
  ...input,
  uid: 'source-employee',
  employeeNumber: 'DEMO-OLD',
  barcode: 'DEMO-OLD',
  employeeStatus: 'RESIGNED',
  resignDate: '2026-12-01',
}
const created: Employee = {
  ...input,
  uid: 'new-employee',
  employeeNumber: 'DEMO-NEW',
  barcode: 'DEMO-NEW',
}
vi.mock('@/features/employees/components/employee-form', () => ({
  EmployeeForm: ({
    onSubmit,
    isPending,
    submitLabel,
  }: {
    onSubmit: (input: EmployeeInput, files: EmployeeFiles) => Promise<void>
    isPending: boolean
    submitLabel?: string
  }) => (
    <button
      disabled={isPending}
      onClick={() => {
        void onSubmit(input, {}).catch(() => undefined)
      }}
    >
      {submitLabel}
    </button>
  ),
}))
afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
})

async function setup(record = source, failNewRead = false) {
  let failed = false
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
    if (url === '/employees/new-employee') {
      if (failNewRead && !failed) {
        failed = true
        throw new Error('Read failed')
      }
      return { data: created }
    }
    return { data: record }
  })
  const post = vi
    .spyOn(apiClient, 'post')
    .mockResolvedValue({ data: { uid: created.uid } })
  const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({ status: 204 })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const screen = await render(
    <QueryClientProvider client={client}>
      <EmployeeRehirePage sourceUid={record.uid} />
    </QueryClientProvider>
  )
  return { screen, client, post, patch }
}

it('requires confirmation and creates a new employee through rehire, never ordinary registration', async () => {
  const { screen, client, post } = await setup()
  await screen.getByRole('button', { name: 'Daftarkan dengan ID baru' }).click()
  expect(post).not.toHaveBeenCalled()
  await screen
    .getByRole('textbox', { name: /Konfirmasi dengan mengetik ID lama/ })
    .fill('DEMO-OLD')
  await screen.getByRole('button', { name: 'Daftarkan dengan ID baru' }).click()
  await expect.poll(() => navigate.mock.calls.length).toBe(1)
  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith('/employees/source-employee/rehire', {
    employee: input,
    confirmation: 'DEMO-OLD',
  })
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({ params: { employeeUid: created.uid } })
  )
  client.clear()
})

it('continues on the persisted new UID when the read after creation fails', async () => {
  const { screen, client, post, patch } = await setup(source, true)
  await screen
    .getByRole('textbox', { name: /Konfirmasi dengan mengetik ID lama/ })
    .fill('DEMO-OLD')
  await screen.getByRole('button', { name: 'Daftarkan dengan ID baru' }).click()
  await expect
    .element(screen.getByRole('alert'))
    .toHaveTextContent('ID baru sudah dibuat')
  await screen.getByRole('button', { name: 'Lanjutkan penyimpanan' }).click()
  await expect.poll(() => navigate.mock.calls.length).toBe(1)
  expect(post).toHaveBeenCalledTimes(1)
  expect(patch).toHaveBeenCalledWith(
    '/employees/new-employee',
    expect.any(Object)
  )
  client.clear()
})

it.each([
  { ...source, employeeStatus: 'ACTIVE' as const },
  { ...source, resignDate: undefined },
  {
    ...source,
    nextEmployeeUid: created.uid,
    nextEmployeeNumber: created.employeeNumber,
  },
])(
  'blocks a source that is active, lacks a resign date, or already has a new period',
  async (record) => {
    const { screen, client, post } = await setup(record)
    await expect.element(screen.getByRole('alert')).toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: 'Daftarkan dengan ID baru' }))
      .not.toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
    client.clear()
  }
)
