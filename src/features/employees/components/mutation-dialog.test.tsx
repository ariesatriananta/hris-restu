import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { apiClient } from '@/lib/api-client'
import type { Employee } from '../domain'
import { MutationDialog } from './mutation-dialog'

const lookups = {
  sites: [{ code: 'JEPARA', name: 'Jepara' }],
  departments: [{ name: 'Produksi', siteCode: 'JEPARA' }],
  positions: [{ name: 'Operator Produksi' }],
  productionModules: [
    { uid: 'module-demo', name: 'Modul B', siteCode: 'JEPARA' },
  ],
  productionModuleSections: [
    { uid: 'section-demo', moduleUid: 'module-demo', sectionName: 'Linting' },
  ],
}

it('reviews and saves a type change while retaining locked placement fields', async () => {
  const employee: Employee = {
    uid: 'synthetic-employee',
    employeeNumber: 'DEMO',
    barcode: 'DEMO',
    fullName: 'Pegawai Dummy',
    site: 'JEPARA',
    employeeType: 'TRAINING',
    employeeStatus: 'ACTIVE',
    gender: 'MALE',
    joinDate: '2026-01-01',
    department: 'Produksi',
    position: 'Operator Produksi',
    productionModuleUid: 'module-demo',
    productionModuleSectionUid: 'section-demo',
    workGroup: null as unknown as undefined,
  }
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => ({
    data: url === '/employees/lookups' ? lookups : [],
  }))
  const save = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  await render(
    <QueryClientProvider client={client}>
      <MutationDialog employee={employee} open onOpenChange={() => {}} />
    </QueryClientProvider>
  )
  await page
    .getByRole('combobox', { name: /Jenis perubahan/ })
    .selectOptions('TYPE_CHANGE')
  await page
    .getByRole('combobox', { name: /Jenis karyawan baru/ })
    .selectOptions('BORONGAN')
  await page.getByRole('button', { name: 'Tinjau mutasi', exact: true }).click()
  await expect.element(page.getByRole('alertdialog')).toBeVisible()
  await page.getByRole('button', { name: 'Simpan mutasi', exact: true }).click()
  await expect.poll(() => save.mock.calls.length).toBe(1)
  expect(save).toHaveBeenCalledWith(
    '/employees/synthetic-employee/mutations',
    expect.objectContaining({
      site: 'JEPARA',
      department: 'Produksi',
      position: 'Operator Produksi',
      employeeType: 'BORONGAN',
      productionModuleSectionUid: 'section-demo',
    })
  )
  client.clear()
  vi.restoreAllMocks()
})
