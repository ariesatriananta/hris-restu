import { describe, expect, it } from 'vitest'
import {
  canAssignSiteAssistance,
  siteAssistanceState,
} from './site-assistances'

describe('Periode perbantuan', () => {
  const period = {
    status: 'ACTIVE' as const,
    effectiveFrom: '2026-12-04',
    effectiveTo: '2026-12-06',
  }
  it('menghitung hari terakhir tujuan secara inklusif dan mendukung tanpa tanggal selesai', () => {
    expect(siteAssistanceState(period, '2026-12-03')).toBe('Terjadwal')
    expect(siteAssistanceState(period, '2026-12-04')).toBe('Aktif')
    expect(siteAssistanceState(period, '2026-12-06')).toBe('Aktif')
    expect(siteAssistanceState(period, '2026-12-07')).toBe('Selesai')
    expect(
      siteAssistanceState({ ...period, effectiveTo: null }, '2027-02-01')
    ).toBe('Aktif')
    expect(
      siteAssistanceState({ ...period, status: 'CANCELLED' }, '2026-12-05')
    ).toBe('Dibatalkan')
  })
  it('hanya menawarkan aksi bagi Borongan dan Training aktif', () => {
    expect(
      canAssignSiteAssistance({
        employeeType: 'BORONGAN',
        employeeStatus: 'ACTIVE',
      })
    ).toBe(true)
    expect(
      canAssignSiteAssistance({
        employeeType: 'TRAINING',
        employeeStatus: 'ACTIVE',
      })
    ).toBe(true)
    expect(
      canAssignSiteAssistance({
        employeeType: 'BORONGAN',
        employeeStatus: 'RESIGNED',
      })
    ).toBe(false)
    expect(
      canAssignSiteAssistance({
        employeeType: 'BULANAN',
        employeeStatus: 'ACTIVE',
      })
    ).toBe(false)
  })
})
