import { z } from 'zod'
import { createFileRoute } from '@tanstack/react-router'
import { EmployeeFormPage } from '@/features/employees/components/employee-form-page'
import { EmployeeRehirePage } from '@/features/employees/components/employee-rehire-page'

export const Route = createFileRoute(
  '/_authenticated/karyawan/tambah-karyawan'
)({
  validateSearch: z.object({
    returnTo: z.string().optional(),
    rehireFrom: z.string().uuid().optional(),
  }),
  component: RouteComponent,
})

function RouteComponent() {
  const { returnTo, rehireFrom } = Route.useSearch()
  return rehireFrom ? (
    <EmployeeRehirePage
      key={rehireFrom}
      sourceUid={rehireFrom}
      returnTo={returnTo}
    />
  ) : (
    <EmployeeFormPage returnTo={returnTo} />
  )
}
