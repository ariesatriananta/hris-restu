import { describe, expect, it } from 'vitest'
import type { ScheduledEmployeeMutation } from './domain'
import { canPrepareScheduledPkwt } from './scheduled-contract-transition'

const schedule: ScheduledEmployeeMutation = {
  uid: 'mutation-demo',
  employeeUid: 'employee-demo',
  employeeName: 'DEMO',
  employeeNumber: 'DEMO',
  sourceSite: 'JEPARA',
  sourceEmployeeType: 'TRAINING',
  site: 'JEPARA',
  employeeType: 'BORONGAN',
  effectiveFrom: '2026-12-07',
  changeType: 'TYPE_CHANGE',
  status: 'SCHEDULED',
}

describe('scheduled PKWT preparation entry', () => {
  it('offers PKWT for a pending Borongan type change at the same site', () => {
    expect(canPrepareScheduledPkwt(schedule)).toBe(true)
  })
  it('does not offer preparation for failed, applied, or cancelled mutations', () => {
    for (const status of ['FAILED', 'APPLIED', 'CANCELLED'] as const) {
      expect(canPrepareScheduledPkwt({ ...schedule, status })).toBe(false)
    }
  })
  it('excludes other destination types, site changes, and placement-only changes', () => {
    expect(
      canPrepareScheduledPkwt({ ...schedule, sourceEmployeeType: 'HARIAN' })
    ).toBe(false)
    expect(
      canPrepareScheduledPkwt({ ...schedule, employeeType: 'TRAINING' })
    ).toBe(false)
    expect(canPrepareScheduledPkwt({ ...schedule, site: 'KLATEN' })).toBe(false)
    expect(
      canPrepareScheduledPkwt({ ...schedule, changeType: 'TRANSFER' })
    ).toBe(false)
  })
})
