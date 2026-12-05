import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { apiClient } from '@/lib/api-client'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from '@/components/ui/dropdown-menu'
import { employeeExportParams } from '../data/employee-export'
import type { EmployeeListParams } from '../domain'
import { EmployeeExportMenuItem } from './employee-export-menu-item'

afterEach(() => vi.restoreAllMocks())
async function openExportMenu(params: EmployeeListParams) {
  await render(
    <DropdownMenu>
      <DropdownMenuTrigger>Opsi tampilan</DropdownMenuTrigger>
      <DropdownMenuContent>
        <EmployeeExportMenuItem params={params} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
  await page.getByRole('button', { name: 'Opsi tampilan' }).click()
}
it('shows a JSON error returned as a blob without downloading a broken workbook', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValue({
    isAxiosError: true,
    response: {
      data: new Blob(
        [JSON.stringify({ message: 'Persempit filter export.' })],
        { type: 'application/json' }
      ),
    },
  })
  const create = vi.spyOn(URL, 'createObjectURL')
  const error = vi
    .spyOn(toast, 'error')
    .mockImplementation(() => 'synthetic-toast')
  await openExportMenu({ page: 1, pageSize: 50 })
  await page.getByRole('menuitem', { name: 'Export Excel' }).click()
  await expect.poll(() => error.mock.calls.length).toBe(1)
  expect(error).toHaveBeenCalledWith('Persempit filter export.')
  expect(create).not.toHaveBeenCalled()
  await expect
    .element(page.getByRole('menuitem', { name: 'Export Excel' }))
    .toBeEnabled()
})
it('sends all active filters and excludes pagination from export', () => {
  expect(
    employeeExportParams({
      query: 'Dummy',
      isPocokan: ['true'],
      site: ['JEPARA'],
      employeeType: ['TRAINING'],
      employeeStatus: ['ACTIVE'],
      productionModule: ['mod-a'],
      productionSection: ['section-a'],
      page: 7,
      pageSize: 50,
    })
  ).toEqual({
    query: 'Dummy',
    isPocokan: 'true',
    site: 'JEPARA',
    employeeType: 'TRAINING',
    employeeStatus: 'ACTIVE',
    productionModule: 'mod-a',
    productionSection: 'section-a',
  })
  expect(
    employeeExportParams({
      site: 'ALL',
      employeeStatus: [],
      page: 1,
      pageSize: 50,
    }).employeeStatus
  ).toBe('')
})
it('downloads the response as an XLSX file and releases its object URL', async () => {
  const blob = new Blob(['synthetic workbook'])
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: blob })
  const create = vi
    .spyOn(URL, 'createObjectURL')
    .mockReturnValue('blob:synthetic-export')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/^master-karyawan-\d{4}-\d{2}-\d{2}\.xlsx$/)
    })
  await openExportMenu({ site: ['JEPARA'], page: 8, pageSize: 50 })
  await page.getByRole('menuitem', { name: 'Export Excel' }).click()
  await expect.poll(() => click.mock.calls.length).toBe(1)
  expect(get).toHaveBeenCalledWith('/employees/export.xlsx', {
    params: expect.objectContaining({ site: 'JEPARA' }),
    responseType: 'blob',
  })
  expect(create).toHaveBeenCalledWith(blob)
  await expect.poll(() => revoke.mock.calls.length).toBe(1)
})

it('exports the Pocokan filter for all pages', () => {
  expect(employeeExportParams({ isPocokan: ['true'], page: 4 })).toMatchObject({
    isPocokan: 'true',
  })
  expect(employeeExportParams({ isPocokan: ['false'] })).toMatchObject({
    isPocokan: 'false',
  })
})
