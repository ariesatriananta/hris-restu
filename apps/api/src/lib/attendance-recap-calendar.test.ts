import type { Pool } from 'mysql2/promise'
import { describe, expect, it, vi } from 'vitest'
import {
  loadAttendanceRecapProjection,
  summarizeAttendanceRecap,
} from './attendance-recap.js'

vi.mock('../db.js', () => ({ pool: {} }))

const date = '2026-08-06'
const employee = {
  businessDate: date,
  employeeId: 1,
  employeeUid: '11111111-1111-4111-8111-111111111111',
  employeeNumber: 'DEMO-001',
  employeeName: 'Karyawan Uji',
  historySiteId: 1,
  site: 'JEPARA',
  siteName: 'Jepara',
  employeeType: 'BORONGAN',
  employmentCount: 1,
  allowsAttendance: 1,
  assignmentCount: 1,
  assignmentId: 1,
  shiftSiteId: 1,
  workDays: '[1,2,3,4,5]',
  attendanceUid: null,
  attendanceSiteId: null,
  workedMinutes: null,
}
const holiday = {
  siteId: 1,
  businessDate: date,
  calendarType: 'SITE_HOLIDAY',
  name: 'Libur Site Jepara',
  eventId: null,
  siteRuleId: 1,
}

async function project(
  rows: Record<string, unknown>[] = [employee],
  rules: Record<string, unknown>[] = [holiday]
) {
  // All reads are mocked; unexpected queries (including writes) fail the test.
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('FROM (SELECT CAST')) return [rows]
    if (sql.includes('FROM attendance_calendar_events ace')) return [rules]
    if (sql.includes('FROM attendance_corrections ac')) return [[]]
    if (sql.includes('FROM attendance_classification_requests')) return [[]]
    if (sql.includes('FROM attendance_daily_finalization_runs r')) {
      return [[{ siteId: 1, businessDate: date, status: 'SUCCEEDED', summary: '{}' }]]
    }
    throw new Error('Unexpected recap query')
  })
  return loadAttendanceRecapProjection(
    {
      dateFrom: date,
      dateTo: date,
      goLiveDate: '2026-08-01',
      sites: [
        { id: 1, uid: 'site-jepara', code: 'JEPARA', name: 'Jepara' },
        { id: 2, uid: 'site-klaten', code: 'KLATEN', name: 'Klaten' },
      ],
    },
    { query } as unknown as Pool
  )
}

describe('attendance recap calendar projection', () => {
  it.each(['SITE_HOLIDAY', 'NATIONAL_HOLIDAY', 'COLLECTIVE_LEAVE'])(
    'shows %s before initialization but still requires saved attendance for finalization',
    async (calendarType) => {
      const result = await project([employee], [{ ...holiday, calendarType }])
      expect(result.details).toHaveLength(1)
      expect(result.details[0]).toMatchObject({
        status: 'HOLIDAY',
        virtual: true,
        calendarDayType: 'HOLIDAY',
        calendarReasonType: calendarType,
        calendarName: holiday.name,
        clockInAt: null,
        clockOutAt: null,
      })
      expect(result.completeness.exportAllowed).toBe(false)
      expect(result.completeness.sites[0]).toMatchObject({
        status: 'PARTIAL',
        reasons: ['Record Attendance yang diwajibkan belum tersedia.'],
      })
      expect(summarizeAttendanceRecap(result.details)[0]).toMatchObject({
        holiday: 1, scheduledDays: 0, present: 0, absent: 0,
      })
    }
  )

  it('keeps an ordinary missing workday empty', async () => {
    expect((await project([employee], [])).details).toEqual([])
  })

  it('keeps weekly off virtual and not requiring finalization', async () => {
    const result = await project([{ ...employee, workDays: '[1,2,3]' }], [])
    expect(result.details[0]).toMatchObject({ status: 'WEEKLY_OFF', virtual: true })
    expect(result.completeness.sites[0].status).toBe('NOT_REQUIRED')
  })

  it('honors a workday override over a holiday', async () => {
    const result = await project([employee], [
      holiday,
      { ...holiday, calendarType: 'WORKDAY_OVERRIDE', name: 'Masuk khusus' },
    ])
    expect(result.details).toEqual([])
  })

  it.each(['PRESENT', 'ABSENT'])('preserves saved %s on a holiday', async (status) => {
    const clockInAt = status === 'PRESENT' ? `${date}T07:00:00+07:00` : null
    const result = await project([{
      ...employee,
      attendanceUid: 'attendance-demo',
      attendanceSiteId: 1,
      attendanceStatus: status,
      storedDayType: 'HOLIDAY',
      storedReasonType: 'SITE_HOLIDAY',
      storedCalendarName: 'Libur tersimpan',
      clockInAt,
    }])
    expect(result.details[0]).toMatchObject({
      status, virtual: false, calendarDayType: 'HOLIDAY',
      calendarName: 'Libur tersimpan', clockInAt,
    })
  })

  it('does not apply a Jepara holiday to Klaten', async () => {
    const result = await project([
      employee,
      { ...employee, employeeId: 2, employeeUid: 'employee-klaten',
        historySiteId: 2, shiftSiteId: 2, site: 'KLATEN', siteName: 'Klaten' },
    ])
    expect(result.details.map((item) => item.site)).toEqual(['JEPARA'])
  })
})
