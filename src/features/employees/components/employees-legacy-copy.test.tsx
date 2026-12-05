import { afterEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { apiClient } from '@/lib/api-client'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Employee } from '../domain'
import { EmployeesTable } from './employees-table'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}))
afterEach(() => vi.restoreAllMocks())
it('copies only checked employee UIDs and writes 17 spreadsheet cells after fetching current data', async () => {
  const employees: Employee[] = ['A', 'B'].map((suffix) => ({
    uid: `00000000-0000-4000-8000-00000000000${suffix === 'A' ? '1' : '2'}`,
    fullName: `Dummy ${suffix}`,
    employeeNumber: `SYNTH-${suffix}`,
    barcode: `SYNTH-${suffix}`,
    gender: 'MALE',
    site: 'JEPARA',
    employeeType: 'BORONGAN',
    employeeStatus: 'ACTIVE',
    joinDate: '2026-01-01',
  }))
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({
    data: {
      items: [
        {
          ...employees[1],
          city: 'Semarang',
          nationalIdNumber: '0000000000000001',
        },
      ],
    },
  })
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue()
  await render(
    <TooltipProvider>
      <EmployeesTable
        data={{ items: employees, total: 2, page: 1, pageSize: 50 }}
        columns={[
          { accessorKey: 'fullName', header: 'Karyawan' },
          ...['site', 'employeeType', 'employeeStatus'].map((id) => ({
            id,
            header: id,
          })),
        ]}
        search={{}}
        navigate={() => {}}
        onEdit={() => {}}
      />
    </TooltipProvider>
  )
  await page
    .getByRole('cell', { name: 'Pilih Dummy B', exact: true })
    .getByRole('checkbox')
    .click()
  await page
    .getByRole('button', { name: 'Copy ke Sistem Lama', exact: true })
    .click()
  await expect.poll(() => write.mock.calls.length).toBe(1)
  expect(post).toHaveBeenCalledWith('/employees/legacy-copy', {
    employeeUids: [employees[1].uid],
  })
  const clip = write.mock.calls[0][0][0]
  const html = await (await clip.getType('text/html')).text()
  const cells = new DOMParser()
    .parseFromString(html, 'text/html')
    .querySelectorAll('td')
  expect(cells).toHaveLength(17)
  expect(cells[1].textContent).toBe('DUMMY B')
  expect(cells[3].textContent).toBe('0000000000000001')
  expect(cells[13].textContent).toBe('SEMARANG')
})
