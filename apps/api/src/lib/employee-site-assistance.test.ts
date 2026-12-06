import { describe, expect, it, vi } from 'vitest'
import type { PoolConnection } from 'mysql2/promise'
import { assistanceDatesOverlap, assertAssistanceDatesUnused, assertNoSiteAssistance } from './employee-site-assistance.js'

describe('perbantuan site date boundaries', () => {
  it('uses inclusive dates and an open-ended assignment', () => {
    expect(assistanceDatesOverlap({ from: '2026-12-04', to: '2026-12-06' }, { from: '2026-12-06' })).toBe(true)
    expect(assistanceDatesOverlap({ from: '2026-12-04', to: '2026-12-06' }, { from: '2026-12-07' })).toBe(false)
    expect(assistanceDatesOverlap({ from: '2026-12-04' }, { from: '2027-12-07', to: '2027-12-10' })).toBe(true)
  })
  it('locks the employee before checking conflicting schedules', async () => {
    const query = vi.fn().mockResolvedValueOnce([[{ id: 1 }]]).mockResolvedValueOnce([[{ uid: 'synthetic' }]])
    await expect(assertNoSiteAssistance({ query } as unknown as PoolConnection, 1, '2026-12-04')).rejects.toMatchObject({ status: 409 })
    expect(query.mock.calls[0][0]).toContain('FROM employees')
    expect(query.mock.calls[1][1]).toEqual([1, null, '2026-12-04'])
  })
  it('allows a date range with no assistance', async () => {
    const query = vi.fn().mockResolvedValue([[]])
    await expect(assertNoSiteAssistance({ query } as unknown as PoolConnection, 1, '2026-12-07', '2026-12-10')).resolves.toBeUndefined()
  })
  it.each(['attendance', 'production', 'payroll', 'classification', 'finalization'])('blocks changing dates containing %s facts', async kind => {
    const query = vi.fn().mockResolvedValue([[{ kind }]])
    await expect(assertAssistanceDatesUnused({ query } as unknown as PoolConnection, 1, '2026-12-07', null)).rejects.toMatchObject({ status: 409 })
    expect(query.mock.calls[0][1]).toEqual([1, '2026-12-07', null, 1, '2026-12-07', null, 1, null, '2026-12-07', '2026-12-07', null, 1, null, 1, 1, null, '2026-12-07'])
  })
})
