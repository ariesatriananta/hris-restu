import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import type { NavigateFn } from '@/hooks/use-table-url-state'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RecordsTable, type EmployeeRecordRow } from './records-table'

const mocks = vi.hoisted(() => ({ navigate: vi.fn() }))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => mocks.navigate,
  Link: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}))
it('retains hidden selected contracts and includes them in create multiple across page changes', async () => {
  const records: EmployeeRecordRow[] = ['A', 'B'].map((suffix) => ({
    uid: `record-${suffix}`,
    employeeUid: `employee-${suffix}`,
    title: `Dummy ${suffix}`,
    employee: `Dummy ${suffix}`,
    site: 'JEPARA',
    status: 'ACTIVE',
    detail: 'Synthetic',
  }))
  function Harness() {
    const [index, setIndex] = useState(0)
    const navigate: NavigateFn = () => {}
    return (
      <TooltipProvider>
        <button onClick={() => setIndex(1)}>Halaman berikutnya</button>
        <button onClick={() => setIndex(0)}>Halaman sebelumnya</button>
        <RecordsTable
          data={{
            items: [records[index]],
            total: 2,
            page: index + 1,
            pageSize: 1,
          }}
          search={{ contractPage: index + 1 }}
          navigate={navigate}
          prefix='contract'
          statuses={['ACTIVE']}
          onEdit={() => {}}
          isPending={false}
          isError={false}
          onRetry={() => {}}
        />
      </TooltipProvider>
    )
  }
  await render(<Harness />)
  await page
    .getByRole('checkbox', { name: 'Pilih kontrak Dummy A', exact: true })
    .click()
  await page.getByRole('button', { name: 'Halaman berikutnya' }).click()
  await expect
    .element(page.getByLabelText('1 selected', { exact: true }))
    .toBeVisible()
  await page
    .getByRole('checkbox', { name: 'Pilih kontrak Dummy B', exact: true })
    .click()
  await expect
    .element(page.getByLabelText('2 selected', { exact: true }))
    .toBeVisible()
  await page
    .getByRole('button', { name: 'Create Multiple Kontrak', exact: true })
    .click()
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      search: expect.objectContaining({
        employeeUids: 'employee-A,employee-B',
      }),
    })
  )
  await page.getByRole('button', { name: 'Halaman sebelumnya' }).click()
  await expect
    .element(
      page.getByRole('checkbox', { name: 'Pilih kontrak Dummy A', exact: true })
    )
    .toBeChecked()
  await page
    .getByRole('button', { name: 'Clear selection', exact: true })
    .click()
  await expect
    .element(
      page.getByRole('checkbox', { name: 'Pilih kontrak Dummy A', exact: true })
    )
    .not.toBeChecked()
})
