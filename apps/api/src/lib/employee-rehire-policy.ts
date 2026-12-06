import { ApiError } from './errors.js'

export type RehirePeriod = {
  id: number
  employeeStatus: string
  resignDate: string | null
  previousEmployeeId: number | null
}

export function assertEmployeeRehireAllowed(input: {
  source: RehirePeriod
  periods: RehirePeriod[]
  joinDate: string
  joinDateTraining?: string | null
  joinDateBorong?: string | null
  confirmation: string
  employeeNumber: string
}) {
  const { source, periods, joinDate } = input
  if (input.confirmation !== input.employeeNumber) throw new ApiError(422, 'Nomor karyawan konfirmasi tidak sesuai.')
  if (source.employeeStatus !== 'RESIGNED') throw new ApiError(409, 'Masuk kembali hanya tersedia untuk karyawan Resign.')
  if (!source.resignDate) throw new ApiError(409, 'Tanggal resign lama belum diketahui. Tanggal resign perlu dikoreksi oleh administrator sebelum masuk kembali.')
  if (periods.some(period => period.previousEmployeeId === source.id)) throw new ApiError(409, 'Karyawan ini sudah didaftarkan masuk kembali. Buka data karyawan baru yang sudah dibuat.')
  if (periods.some(period => period.employeeStatus !== 'RESIGNED')) throw new ApiError(409, 'Orang yang sama masih memiliki data kepegawaian aktif atau proses onboarding yang belum selesai.')
  if (periods.some(period => !period.resignDate || joinDate <= period.resignDate)) throw new ApiError(422, 'Tanggal masuk kembali harus setelah tanggal resign seluruh periode kerja sebelumnya.')
  const phases = [input.joinDateTraining, input.joinDateBorong].filter((date): date is string => Boolean(date))
  if (phases.some(date => periods.some(period => period.resignDate && date <= period.resignDate))) {
    throw new ApiError(422, 'Tanggal fase Training/Borong baru harus setelah tanggal resign seluruh periode kerja sebelumnya.')
  }
}
