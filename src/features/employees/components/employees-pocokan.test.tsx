import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import type { NavigateFn } from '@/hooks/use-table-url-state'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Employee } from '../domain'
import { createEmployeeColumns } from './employees-columns'
import { EmployeesTable } from './employees-table'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
it('shows Pocokan badge and preserves other URL filters when filtering Pocokan', async () => {
  const employee: Employee = {
    uid: 'synthetic-pocokan',
    employeeNumber: 'SYNTH-001',
    barcode: 'SYNTH-001',
    fullName: 'Dummy Pocokan',
    employeeType: 'BORONGAN',
    employeeStatus: 'ACTIVE',
    site: 'JEPARA',
    gender: 'MALE',
    joinDate: '2026-12-06',
    isPocokan: true,
  }
  const patches: Record<string, unknown>[] = []
  const previous = { page: 1, filter: 'Dummy', site: ['JEPARA'] }
  const navigate: NavigateFn = (options) => {
    const next =
      typeof options.search === 'function'
        ? options.search(previous)
        : options.search
    if (next && next !== true) patches.push(next)
  }
  const screen = await render(
    <TooltipProvider>
      <EmployeesTable
        data={{ items: [employee], total: 1, page: 1, pageSize: 50 }}
        columns={createEmployeeColumns(
          () => {},
          () => {}
        )}
        search={previous}
        navigate={navigate}
        onEdit={() => {}}
      />
    </TooltipProvider>
  )
  await expect
    .element(screen.getByText('Pocokan', { exact: true }).first())
    .toBeVisible()
  await screen.getByRole('button', { name: 'Pocokan', exact: true }).click()
  await screen.getByRole('option', { name: 'Ya', exact: true }).click()
  expect(patches[patches.length - 1]).toMatchObject({
    filter: 'Dummy',
    site: ['JEPARA'],
    isPocokan: ['true'],
    page: undefined,
  })
})
