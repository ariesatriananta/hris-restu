import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { apiClient } from '@/lib/api-client'
import type { BatchContractStatusItem } from '../data/batch-contract-status'
import type { EmployeeContract } from '../domain'
import { BatchContractStatusDialog } from './batch-contract-status-dialog'

afterEach(() => vi.restoreAllMocks())
const contracts: EmployeeContract[] = ['A', 'B'].map((suffix) => ({
  uid: `contract-${suffix}`,
  employeeUid: `employee-${suffix}`,
  employeeName: `Pegawai Dummy ${suffix}`,
  contractNumber: `DEMO-${suffix}`,
  contractType: 'PKWT',
  sequenceNumber: 1,
  startDate: '2026-01-01',
  endDate: '2027-12-31',
  status: 'ACTIVE',
}))
async function open() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  const onSaved = vi.fn()
  const onClose = vi.fn()
  await render(
    <QueryClientProvider client={client}>
      <BatchContractStatusDialog
        contracts={contracts}
        onSaved={onSaved}
        onClose={onClose}
      />
    </QueryClientProvider>
  )
  await page
    .getByRole('textbox', { name: 'Alasan untuk semua' })
    .fill('Alasan dummy')
  await page.getByRole('button', { name: 'Terapkan ke semua baris' }).click()
  return { client, onSaved, onClose }
}

it('previews row overrides and only saves after explicit confirmation', async () => {
  const post = vi
    .spyOn(apiClient, 'post')
    .mockImplementation(async (url, body) => {
      const { items } = body as { items: BatchContractStatusItem[] }
      return {
        data: url.endsWith('-preview')
          ? {
              canSubmit: true,
              items: items.map((item) => ({
                ...item,
                valid: true,
                mode: 'IMMEDIATE',
              })),
            }
          : {
              processed: items.map((item) => ({ ...item, status: 'APPLIED' })),
            },
      }
    })
  const { client, onSaved, onClose } = await open()
  await page
    .getByRole('combobox', { name: 'Aksi DEMO-B', exact: true })
    .selectOptions('TERMINATE')
  await page
    .getByRole('textbox', { name: 'Alasan DEMO-B', exact: true })
    .fill('Alasan khusus dummy')
  await page.getByRole('button', { name: 'Tinjau batch', exact: true }).click()
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeEnabled()
  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][1]).toEqual({
    items: [
      expect.objectContaining({ action: 'RESIGN', reason: 'Alasan dummy' }),
      expect.objectContaining({
        action: 'TERMINATE',
        reason: 'Alasan khusus dummy',
      }),
    ],
  })
  await page.getByRole('button', { name: 'Konfirmasi batch' }).click()
  await expect.element(page.getByRole('alertdialog')).toBeVisible()
  expect(post).toHaveBeenCalledTimes(1)
  await page
    .getByRole('button', { name: 'Simpan seluruh batch', exact: true })
    .click()
  await expect.poll(() => onSaved.mock.calls.length).toBe(1)
  expect(onClose).toHaveBeenCalledOnce()
  expect(post.mock.calls[1]).toEqual([
    '/employees/contracts/batch/status-change',
    post.mock.calls[0][1],
  ])
  client.clear()
})

it('blocks invalid rows and requires another preview after editing or removing rows', async () => {
  vi.spyOn(apiClient, 'post').mockImplementation(async (_url, body) => {
    const { items } = body as { items: BatchContractStatusItem[] }
    return {
      data: {
        canSubmit: items.length === 1,
        items: items.map((item, index) => ({
          ...item,
          valid: index === 0,
          mode: 'IMMEDIATE',
          ...(index ? { error: 'Kontrak sumber tidak valid.' } : {}),
        })),
      },
    }
  })
  const { client } = await open()
  await page.getByRole('button', { name: 'Tinjau batch', exact: true }).click()
  await expect
    .element(page.getByText('Kontrak sumber tidak valid.'))
    .toBeVisible()
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeDisabled()
  await page.getByRole('button', { name: 'Hapus DEMO-B dari batch' }).click()
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeDisabled()
  await page.getByRole('button', { name: 'Tinjau batch', exact: true }).click()
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeEnabled()
  await page
    .getByRole('textbox', { name: 'Alasan DEMO-A', exact: true })
    .fill('Koreksi alasan dummy')
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeDisabled()
  client.clear()
})

it('requires a new preview when execution is rejected after a successful review', async () => {
  const post = vi
    .spyOn(apiClient, 'post')
    .mockImplementation(async (url, body) => {
      if (!url.endsWith('-preview')) throw new Error('Synthetic stale state')
      const { items } = body as { items: BatchContractStatusItem[] }
      return {
        data: {
          canSubmit: true,
          items: items.map((item) => ({
            ...item,
            valid: true,
            mode: 'IMMEDIATE',
          })),
        },
      }
    })
  const { client, onSaved, onClose } = await open()
  await page.getByRole('button', { name: 'Tinjau batch', exact: true }).click()
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeEnabled()
  await page.getByRole('button', { name: 'Konfirmasi batch' }).click()
  await page
    .getByRole('button', { name: 'Simpan seluruh batch', exact: true })
    .click()
  await expect.poll(() => post.mock.calls.length).toBe(2)
  await expect
    .element(page.getByRole('button', { name: 'Konfirmasi batch' }))
    .toBeDisabled()
  expect(onSaved).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
  client.clear()
})
