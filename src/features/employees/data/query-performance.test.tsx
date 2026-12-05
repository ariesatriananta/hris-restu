import { useState } from 'react'
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { useCreateShiftAssignments } from '@/features/attendance/data/queries'
import {
  useCreateProductionAssignmentsBatch,
  usePreviewProductionAssignmentCorrection,
} from '@/features/production/data/queries'
import {
  employeeKeys,
  useEmployeeList,
  useEmployeeKpiSummary,
  useEmployeeOnboardingReadiness,
  useEmployeeLookups,
  useSaveDocument,
  useTransitionContract,
} from './queries'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  request: vi.fn(),
}))
vi.mock('@/lib/api-client', () => ({ apiClient: mocks }))
const clients: QueryClient[] = []
const count = (path: string) =>
  mocks.get.mock.calls.filter(([url]) => url === path).length
const readinessPath = '/employees/onboarding-readiness'
beforeEach(() => {
  mocks.get
    .mockReset()
    .mockResolvedValue({ data: { items: [], total: 0, page: 1, pageSize: 50 } })
  mocks.post
    .mockReset()
    .mockResolvedValue({ data: { uid: 'synthetic-document' } })
  mocks.request.mockReset().mockResolvedValue({ data: {} })
  focusManager.setFocused(true)
})
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear())
  focusManager.setFocused(undefined)
})
const makeClient = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  })
  clients.push(client)
  return client
}
function ReadQueries() {
  const list = useEmployeeList({ site: 'JEPARA' })
  const summary = useEmployeeKpiSummary({ site: 'JEPARA' })
  const readiness = useEmployeeOnboardingReadiness()
  const lookups = useEmployeeLookups()
  return (
    <output aria-label='read-state'>
      {[list, summary, readiness, lookups].every(
        (query) => query.isSuccess && !query.isFetching
      )
        ? 'ready'
        : 'loading'}
    </output>
  )
}
it('reuses fresh employee reads on refocus and still refetches stale readiness/summary', async () => {
  const client = makeClient()
  const screen = await render(
    <QueryClientProvider client={client}>
      <ReadQueries />
    </QueryClientProvider>
  )
  await expect
    .element(screen.getByLabelText('read-state'))
    .toHaveTextContent('ready')
  focusManager.setFocused(false)
  focusManager.setFocused(true)
  await expect
    .element(screen.getByLabelText('read-state'))
    .toHaveTextContent('ready')
  expect(count(readinessPath)).toBe(1)
  expect(count('/employees/summary')).toBe(1)
  expect(count('/employees')).toBe(1)
  client.setQueryData(
    employeeKeys.onboardingReadiness(),
    { items: [] },
    { updatedAt: Date.now() - 61_000 }
  )
  client.setQueryData(
    employeeKeys.summary({ site: 'JEPARA' }),
    {},
    { updatedAt: Date.now() - 61_000 }
  )
  focusManager.setFocused(false)
  focusManager.setFocused(true)
  await vi.waitFor(() => expect(count(readinessPath)).toBe(2))
  expect(count('/employees/summary')).toBe(2)
  expect(count('/employees')).toBe(1)
})
it('cancels obsolete employee search requests through the HTTP AbortSignal', async () => {
  mocks.get.mockImplementation(() => new Promise(() => {}))
  const client = makeClient()
  function SearchHarness() {
    const [query, setQuery] = useState('first')
    useEmployeeList({ query })
    return <button onClick={() => setQuery('second')}>Search next</button>
  }
  const screen = await render(
    <QueryClientProvider client={client}>
      <SearchHarness />
    </QueryClientProvider>
  )
  await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1))
  const firstSignal = mocks.get.mock.calls[0][1].signal as AbortSignal
  await screen.getByRole('button', { name: 'Search next' }).click()
  await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2))
  expect(firstSignal.aborted).toBe(true)
  expect(mocks.get.mock.calls[1][1].signal.aborted).toBe(false)
})
it('document saves avoid heavy summaries while contract, shift and job changes refresh readiness immediately', async () => {
  const client = makeClient()
  function Mutations() {
    const document = useSaveDocument()
    const contract = useTransitionContract()
    const shift = useCreateShiftAssignments()
    const job = useCreateProductionAssignmentsBatch()
    const preview = usePreviewProductionAssignmentCorrection(
      'synthetic-assignment'
    )
    return (
      <>
        <ReadQueries />
        <button
          onClick={() =>
            document.mutate({
              input: {
                employeeUid: 'synthetic-employee',
                documentType: 'KTP',
                name: 'Synthetic',
                status: 'ACTIVE',
              },
            })
          }
        >
          Save document
        </button>
        <button
          onClick={() =>
            contract.mutate({
              uid: 'synthetic-contract',
              action: 'activate',
              input: {},
            })
          }
        >
          Activate contract
        </button>
        <button
          onClick={() =>
            shift.mutate({
              shiftUid: 'synthetic-shift',
              employeeUids: ['synthetic-employee'],
              effectiveFrom: '2026-12-06',
              workDays: [1, 2, 3, 4, 5],
            })
          }
        >
          Assign shift
        </button>
        <button
          onClick={() =>
            job.mutate({
              site: 'JEPARA',
              effectiveFrom: '2026-12-06',
              items: [
                { employeeUid: 'synthetic-employee', jobUid: 'synthetic-job' },
              ],
            })
          }
        >
          Assign job
        </button>
        <button
          onClick={() =>
            preview.mutate({
              jobUid: 'synthetic-job',
              effectiveFrom: '2026-12-06',
              effectiveTo: null,
              isPrimary: true,
            })
          }
        >
          Preview job
        </button>
        <output aria-label='mutation-state'>
          {[document, contract, shift, job, preview].some(
            (mutation) => mutation.isPending
          )
            ? 'pending'
            : 'idle'}
        </output>
      </>
    )
  }
  const screen = await render(
    <QueryClientProvider client={client}>
      <Mutations />
    </QueryClientProvider>
  )
  await expect
    .element(screen.getByLabelText('read-state'))
    .toHaveTextContent('ready')
  await screen.getByRole('button', { name: 'Save document' }).click()
  await vi.waitFor(() => expect(count('/employees')).toBe(2))
  await expect
    .element(screen.getByLabelText('mutation-state'))
    .toHaveTextContent('idle')
  expect(count(readinessPath)).toBe(1)
  expect(count('/employees/summary')).toBe(1)
  expect(count('/employees/lookups')).toBe(1)
  for (const [index, button] of [
    'Activate contract',
    'Assign shift',
    'Assign job',
  ].entries()) {
    await screen.getByRole('button', { name: button, exact: true }).click()
    await vi.waitFor(() => expect(count(readinessPath)).toBe(index + 2))
    await expect
      .element(screen.getByLabelText('mutation-state'))
      .toHaveTextContent('idle')
  }
  expect(count('/employees/lookups')).toBe(1)
  await screen.getByRole('button', { name: 'Preview job' }).click()
  await vi.waitFor(() =>
    expect(mocks.post).toHaveBeenCalledWith(
      '/production-structure/assignments/synthetic-assignment/correction-preview',
      expect.anything()
    )
  )
  await expect
    .element(screen.getByLabelText('mutation-state'))
    .toHaveTextContent('idle')
  expect(count(readinessPath)).toBe(4)
})
