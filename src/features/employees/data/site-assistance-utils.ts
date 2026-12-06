import { isAxiosError } from 'axios'

export function parseDate(value: string) {
  return value ? new Date(`${value}T00:00:00`) : undefined
}

export function assistanceError(error: unknown) {
  return isAxiosError<{ message?: string }>(error)
    ? (error.response?.data?.message ?? 'Perbantuan gagal disimpan.')
    : 'Perbantuan gagal disimpan.'
}
