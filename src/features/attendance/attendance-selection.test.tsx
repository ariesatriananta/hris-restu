import { useState, type ComponentProps, type ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ClassificationTable } from './classification-page'
import { CorrectionTable } from './correction-page'
import { MonitoringTable } from './monitoring-page'

const mocks = vi.hoisted(() => ({ review: vi.fn() }))
vi.mock('@/features/attendance/data/queries', async (original) => ({
  ...(await original<typeof import('./data/queries')>()),
  useBulkReviewAttendanceCorrections: () => ({
    mutate: mocks.review,
    isPending: false,
  }),
  useBulkReviewAttendanceClassifications: () => ({
    mutate: mocks.review,
    isPending: false,
  }),
  useAttendanceCorrections: vi.fn(),
  useAttendanceFoundation: vi.fn(),
  useReviewAttendanceCorrection: vi.fn(),
  useAttendanceClassifications: vi.fn(),
  useReviewAttendanceClassification: vi.fn(),
  useCreateAttendanceClassification: vi.fn(),
  useCancelAttendanceClassification: vi.fn(),
  useReverseAttendanceClassification: vi.fn(),
  useAttendanceMonitoring: vi.fn(),
  useAttendanceDashboard: vi.fn(),
  useInitializeAttendance: vi.fn(),
  useCreateAttendanceCorrection: vi.fn(),
}))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/features/attendance/monitoring-bulk-dialog', async (original) => ({
  ...(await original<typeof import('./monitoring-bulk-dialog')>()),
  MonitoringBulkDialog: ({ records }: { records: { uid: string }[] }) => (
    <button
      onClick={() =>
        mocks.review({ uids: records.map((record) => record.uid) })
      }
    >
      Submit monitoring test
    </button>
  ),
}))
const noop = () => {}
const record = (name: string) => ({
  uid: `record-${name}`,
  employeeUid: `employee-${name}`,
  employeeName: `Dummy ${name}`,
  employeeNumber: `TEST-${name}`,
  site: 'JEPARA',
  employeeType: 'BORONGAN',
  employee: {
    fullName: `Dummy ${name}`,
    employeeNumber: `TEST-${name}`,
    employeeType: 'BORONGAN',
  },
  businessDate: '2026-12-06',
  startDate: '2026-12-06',
  endDate: '2026-12-06',
  approvalStatus: 'PENDING',
  classificationType: 'SICK',
  correctionType: 'CLOCK_IN',
  attendanceStatus: 'ABSENT',
  qualityStatus: 'NORMAL',
  abnormalReasons: [],
  availableActions: {
    createCorrection: true,
    approveCorrection: true,
    createClassification: true,
    approveClassification: true,
  },
})
beforeEach(() => mocks.review.mockReset())

for (const kind of ['correction', 'classification', 'monitoring'] as const) {
  it(`${kind}: retains hidden selections, submits all targets, clears on business context changes`, async () => {
    function Harness() {
      const [index, setIndex] = useState(0)
      const [filter, setFilter] = useState('')
      const [site, setSite] = useState<'JEPARA' | 'KLATEN'>('JEPARA')
      const [date, setDate] = useState('2026-12-06')
      const result = {
        data: {
          items: filter === 'empty' ? [] : [record(index === 0 ? 'A' : 'B')],
          total: 2,
          page: index + 1,
          pageSize: 50,
        },
        isPending: false,
        isError: false,
        refetch: noop,
      }
      const common = {
        search: {
          filter,
          page: index + 1,
          site: [site],
          businessDate: date,
          dateFrom: date,
        },
        navigate: noop,
        siteOptions: [],
        productionSectionOptions: [],
        canApprove: true,
        bulkSite: site,
      }
      return (
        <TooltipProvider>
          <button
            onClick={() => {
              setFilter('Dummy B')
              setIndex(1)
            }}
          >
            Search B
          </button>
          <button onClick={() => setFilter('empty')}>Empty results</button>
          <button
            onClick={() => {
              setFilter('')
              setIndex(0)
            }}
          >
            Back A
          </button>
          <button
            onClick={() => setSite(site === 'JEPARA' ? 'KLATEN' : 'JEPARA')}
          >
            Change site
          </button>
          <button onClick={() => setDate('2026-12-07')}>Change date</button>
          {kind === 'correction' ? (
            <CorrectionTable
              {...common}
              result={
                result as unknown as ComponentProps<
                  typeof CorrectionTable
                >['result']
              }
              onOpen={noop}
            />
          ) : kind === 'classification' ? (
            <ClassificationTable
              {...common}
              result={
                result as unknown as ComponentProps<
                  typeof ClassificationTable
                >['result']
              }
              classificationOptions={[]}
              onOpen={noop}
            />
          ) : (
            <MonitoringTable
              {...common}
              result={
                result as unknown as ComponentProps<
                  typeof MonitoringTable
                >['result']
              }
              canCorrect
              canApproveClassification
              canClassify
              onOpenDetail={noop}
              onCorrect={noop}
              onReviewCorrection={noop}
              onReviewClassification={noop}
              onClassify={noop}
            />
          )}
        </TooltipProvider>
      )
    }
    await render(<Harness />)
    if (kind === 'monitoring') {
      await page.getByRole('combobox').first().click()
      await page
        .getByRole('option', { name: 'Approve koreksi', exact: true })
        .click()
    }
    const label = (name: string) =>
      kind === 'monitoring'
        ? `Pilih Dummy ${name}`
        : `Pilih ${kind === 'correction' ? 'koreksi' : 'klasifikasi'} Dummy ${name}`
    const checkbox = (name: string) =>
      page.getByRole('checkbox', { name: label(name), exact: true }).first()
    await checkbox('A').click()
    await page.getByRole('button', { name: 'Search B', exact: true }).click()
    await expect
      .element(page.getByLabelText('1 selected', { exact: true }))
      .toBeVisible()
    const headerLabel =
      kind === 'monitoring'
        ? 'Pilih semua baris yang memenuhi syarat'
        : `Pilih semua ${kind === 'correction' ? 'koreksi' : 'klasifikasi'} menunggu pada halaman ini, maksimal 50`
    const header = page
      .getByRole('checkbox', { name: headerLabel, exact: true })
      .first()
    await header.click()
    await expect
      .element(page.getByLabelText('2 selected', { exact: true }))
      .toBeVisible()
    await header.click()
    await expect
      .element(page.getByLabelText('1 selected', { exact: true }))
      .toBeVisible()
    await checkbox('B').click()
    await page
      .getByRole('button', { name: 'Empty results', exact: true })
      .click()
    await expect
      .element(page.getByLabelText('2 selected', { exact: true }))
      .toBeVisible()
    await page.getByRole('button', { name: 'Back A', exact: true }).click()
    await expect.element(checkbox('A')).toBeChecked()
    await page
      .getByRole('button', {
        name:
          kind === 'monitoring' ? 'Approve koreksi massal' : 'Approve terpilih',
        exact: true,
      })
      .click()
    await page
      .getByRole('button', {
        name:
          kind === 'monitoring' ? 'Submit monitoring test' : 'Setujui 2 data',
        exact: true,
      })
      .click()
    expect(mocks.review).toHaveBeenCalledWith(
      expect.objectContaining({ uids: ['record-A', 'record-B'] }),
      ...(kind === 'monitoring' ? [] : [expect.anything()])
    )
    if (kind !== 'monitoring')
      await page
        .getByRole('button', { name: 'Periksa kembali', exact: true })
        .click()
    await page.getByRole('button', { name: 'Change site', exact: true }).click()
    await expect.element(checkbox('A')).not.toBeChecked()
    await page.getByRole('button', { name: 'Change site', exact: true }).click()
    await expect.element(checkbox('A')).not.toBeChecked()
    await checkbox('A').click()
    await page.getByRole('button', { name: 'Change date', exact: true }).click()
    await expect.element(checkbox('A')).not.toBeChecked()
    if (kind === 'monitoring') {
      await checkbox('A').click()
      await page.getByRole('combobox').first().click()
      await page
        .getByRole('option', { name: 'Approve klasifikasi', exact: true })
        .click()
      await expect.element(checkbox('A')).not.toBeChecked()
    }
  })
}
