import type { ScheduledEmployeeMutation } from './domain'

export function canPrepareScheduledPkwt(schedule: ScheduledEmployeeMutation) {
  return (
    schedule.status === 'SCHEDULED' &&
    schedule.sourceEmployeeType === 'TRAINING' &&
    schedule.changeType === 'TYPE_CHANGE' &&
    schedule.sourceSite === schedule.site &&
    schedule.employeeType === 'BORONGAN'
  )
}
