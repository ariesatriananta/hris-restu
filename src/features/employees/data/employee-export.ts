import type { EmployeeListParams } from '../domain'

export function employeeExportParams(input: EmployeeListParams) {
  const list = (value?: string | string[]) =>
    Array.isArray(value) ? value.join(',') : value === 'ALL' ? undefined : value
  return {
    query: input.query,
    site: list(input.site),
    employeeType: list(input.employeeType),
    employeeStatus: list(input.employeeStatus),
    productionModule: input.productionModule?.join(','),
    productionSection: input.productionSection?.join(','),
  }
}
