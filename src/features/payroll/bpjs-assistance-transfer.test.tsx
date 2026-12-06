import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { apiClient } from '@/lib/api-client'
import { BpjsAssistanceTransfer } from './bpjs-assistance-transfer'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('Pengalihan BPJS perbantuan', () => {
  it('memerlukan konfirmasi dan memberi tahu payroll asal serta tujuan harus dihitung ulang', async () => {
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        data: [
          {
            employeeUid: 'employee',
            fullName: 'Karyawan Fiktif',
            homeSite: 'Semarang',
            contributionMonth: '2026-12',
            amount: '120000.00',
            authorized: false,
            canTransfer: true,
            blockedReason: null,
          },
        ],
      },
    })
    const post = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({
        data: { data: { homeRequiresRecalculation: true } },
      })
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const screen = await render(
      <QueryClientProvider client={client}>
        <BpjsAssistanceTransfer periodUid='period' runUid='run' canCalculate />
      </QueryClientProvider>
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Alihkan ke payroll ini' })
    )
    expect(post).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog')
    await expect.element(dialog).toBeVisible()
    await userEvent.click(dialog.getByRole('button', { name: 'Alihkan BPJS' }))
    await expect.poll(() => post.mock.calls.length).toBe(1)
    expect(post).toHaveBeenCalledWith(
      '/payroll/periods/period/bpjs-transfers/employee',
      { confirmed: true }
    )
    await expect
      .poll(() => toast.success.mock.calls[0]?.[0])
      .toBe('BPJS dialihkan. Hitung ulang payroll asal dan tujuan.')
    client.clear()
  })
})
