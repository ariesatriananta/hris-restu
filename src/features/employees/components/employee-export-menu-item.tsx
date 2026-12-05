import { useState } from 'react'
import { isAxiosError } from 'axios'
import { Download, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { apiClient } from '@/lib/api-client'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { employeeExportParams } from '../data/employee-export'
import type { EmployeeListParams } from '../domain'

export function EmployeeExportMenuItem({
  params,
  disabled,
}: {
  params: EmployeeListParams
  disabled?: boolean
}) {
  const [pending, setPending] = useState(false)
  const download = async () => {
    if (pending) return
    setPending(true)
    try {
      const response = await apiClient.get<Blob>('/employees/export.xlsx', {
        params: employeeExportParams(params),
        responseType: 'blob',
      })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      const date = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date())
      link.href = url
      link.download = `master-karyawan-${date}.xlsx`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success('Export seluruh hasil filter berhasil diunduh.')
    } catch (error) {
      let message = 'Export karyawan gagal. Coba kembali.'
      if (isAxiosError(error)) {
        const data: unknown = error.response?.data
        if (data instanceof Blob) {
          try {
            const parsed = JSON.parse(await data.text()) as { message?: string }
            if (typeof parsed.message === 'string') message = parsed.message
          } catch {
            /* Keep the fallback for a non-JSON server response. */
          }
        } else if (
          data &&
          typeof data === 'object' &&
          'message' in data &&
          typeof data.message === 'string'
        )
          message = data.message
      }
      toast.error(message)
    } finally {
      setPending(false)
    }
  }
  return (
    <DropdownMenuItem
      disabled={disabled || pending}
      onSelect={(event) => {
        event.preventDefault()
        void download()
      }}
    >
      {pending ? <LoaderCircle className='animate-spin' /> : <Download />}
      {pending ? 'Menyiapkan Excel...' : 'Export Excel'}
    </DropdownMenuItem>
  )
}
