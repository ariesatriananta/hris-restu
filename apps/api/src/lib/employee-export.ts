import ExcelJS from 'exceljs'
import { educationLevelLabel } from './education-level.js'
import { employeeNotesForDisplay } from './employee-archive-policy.js'
import { safeSpreadsheetText } from './payroll-output.js'

export const EMPLOYEE_EXPORT_MAX_ROWS = 20_000
export const employeeExportColumns = [
  ['employeeNumber', 'Nomor Karyawan'], ['barcode', 'Barcode'], ['fullName', 'Nama Lengkap'], ['nickname', 'Nama Panggilan'],
  ['gender', 'Jenis Kelamin'], ['nationalIdNumber', 'NIK'], ['familyCardNumber', 'Nomor KK'],
  ['birthPlace', 'Tempat Lahir'], ['birthDate', 'Tanggal Lahir'], ['maritalStatus', 'Status Perkawinan'],
  ['religion', 'Agama'], ['educationLevel', 'Pendidikan Terakhir'], ['address', 'Alamat KTP'], ['rtrw', 'RT/RW'],
  ['kelurahan', 'Kelurahan/Desa'], ['kecamatan', 'Kecamatan'], ['city', 'Kabupaten/Kota'], ['province', 'Provinsi'], ['postalCode', 'Kode Pos'],
  ['phone', 'Nomor HP'], ['email', 'Email'], ['emergencyContactName', 'Nama Kontak Darurat'],
  ['emergencyContactPhone', 'Nomor HP Kontak Darurat'], ['emergencyContactRelation', 'Hubungan Kontak Darurat'],
  ['site', 'Site'], ['department', 'Departemen'], ['position', 'Jabatan'], ['workGroup', 'Kelompok Kerja'],
  ['productionModule', 'Modul Produksi'], ['productionSection', 'Bagian Produksi'],
  ['employeeType', 'Jenis Karyawan'], ['isPocokan', 'Karyawan Pocokan'], ['originFactory', 'Asal Pabrik'], ['employeeStatus', 'Status Karyawan'], ['joinDate', 'Tanggal Bergabung'],
  ['joinDateTraining', 'Mulai Training'], ['joinDateBorong', 'Mulai Borongan'], ['permanentDate', 'Tanggal Pengangkatan Tetap'],
  ['resignDate', 'Tanggal Resign'], ['resignReason', 'Alasan Resign'],
  ['bpjsHealthNumber', 'Nomor BPJS Kesehatan'], ['bpjsEmploymentNumber', 'Nomor BPJS Ketenagakerjaan'],
  ['bankName', 'Bank'], ['bankAccountNumber', 'Nomor Rekening'], ['bankAccountName', 'Nama Pemilik Rekening'], ['taxNumber', 'NPWP'],
  ['contractNumber', 'Nomor Kontrak Terakhir'], ['contractType', 'Jenis Kontrak Terakhir'], ['contractStatus', 'Status Kontrak Terakhir'],
  ['contractStartDate', 'Mulai Kontrak Terakhir'], ['contractEndDate', 'Akhir Kontrak Terakhir'], ['contractSignedDate', 'Tanggal Tanda Tangan Kontrak'],
  ['terminatedAt', 'Tanggal Terminasi Kontrak'], ['terminationReason', 'Alasan Terminasi Kontrak'],
  ['photoUrl', 'Tautan Foto'], ['ktpUrl', 'Tautan Foto KTP'], ['kkUrl', 'Tautan Foto KK'], ['notes', 'Catatan Operasional'],
] as const
const dateFields = new Set(['birthDate', 'joinDate', 'joinDateTraining', 'joinDateBorong', 'permanentDate', 'resignDate',
  'contractStartDate', 'contractEndDate', 'contractSignedDate', 'terminatedAt'])
const labels: Record<string, string> = {
  MALE: 'Laki-laki', 'LAKI-LAKI': 'Laki-laki', FEMALE: 'Perempuan', PEREMPUAN: 'Perempuan',
  ACTIVE: 'Aktif', INACTIVE: 'Tidak Aktif', RESIGNED: 'Resign', BORONGAN: 'Borongan', TRAINING: 'Training',
  HARIAN: 'Harian', BULANAN: 'Bulanan', LEGACY_UNKNOWN: 'Arsip Belum Diketahui',
  SINGLE: 'Belum Kawin', BELUM_KAWIN: 'Belum Kawin', MARRIED: 'Kawin', KAWIN: 'Kawin',
  DIVORCED: 'Cerai Hidup', CERAI_HIDUP: 'Cerai Hidup', WIDOWED: 'Cerai Mati', CERAI_MATI: 'Cerai Mati',
  DRAFT: 'Draft', SCHEDULED: 'Terjadwal', EXPIRED: 'Berakhir', TERMINATED: 'Diterminasi', CANCELLED: 'Dibatalkan',
}
const labelFields = new Set(['gender', 'maritalStatus', 'employeeType', 'employeeStatus', 'contractStatus'])
export function buildEmployeeWorkbook(rows: Record<string, unknown>[], filters: Record<string, unknown>, generatedBy: string, generatedAt = new Date()) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = generatedBy
  workbook.created = generatedAt
  const sheet = workbook.addWorksheet('Data Karyawan', { views: [{ state: 'frozen', ySplit: 1, xSplit: 3 }] })
  sheet.columns = [{ header: 'No', key: 'no', width: 7 }, ...employeeExportColumns.map(([key, header]) => ({
    key, header, width: key === 'address' || key.endsWith('Url') ? 42 : 24,
    style: { numFmt: dateFields.has(key) ? 'dd/mm/yyyy' : '@' },
  }))]
  rows.forEach((source, index) => {
    const values: Record<string, ExcelJS.CellValue> = { no: index + 1 }
    for (const [key] of employeeExportColumns) {
      const raw = source[key]
      if (raw === null || raw === undefined || raw === '') { values[key] = null; continue }
      if (dateFields.has(key)) {
        values[key] = /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? new Date(`${raw}T00:00:00Z`) : null
      } else {
        const value = key === 'isPocokan' ? (raw === true || raw === 1 ? 'Ya' : 'Tidak') : key === 'originFactory' ? (source.isPocokan === true || source.isPocokan === 1 ? raw : '') : key === 'notes' ? employeeNotesForDisplay(raw) : key === 'educationLevel' ? educationLevelLabel(raw)
          : labelFields.has(key) ? labels[String(raw)] ?? raw : raw
        values[key] = safeSpreadsheetText(value)
      }
    }
    sheet.addRow(values)
  })
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: sheet.columnCount } }
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E2459' } }
  sheet.getRow(1).height = 32
  sheet.getRow(1).alignment = { vertical: 'middle', wrapText: true }
  const info = workbook.addWorksheet('Info Export')
  info.columns = [{ width: 30 }, { width: 100 }]
  const timestamp = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'long', timeStyle: 'medium' }).format(generatedAt)
  const filterNames: Record<string, string> = { isPocokan: 'Karyawan Pocokan', query: 'Pencarian', site: 'Site', employeeType: 'Jenis Karyawan', employeeStatus: 'Status Karyawan', productionModule: 'Modul Produksi', productionSection: 'Bagian Produksi' }
  const filterValue = (key: string, value: unknown) => {
    if (key === 'isPocokan') return String(value).split(',').map(flag => flag === 'true' ? 'Ya' : 'Tidak').join(', ')
    if (key === 'productionModule' || key === 'productionSection') {
      const names = [...new Set(rows.map(row => row[key]).filter(Boolean))]
      return names.length ? names.join(', ') : 'Filter dipilih; tidak ada hasil.'
    }
    return key === 'employeeType' || key === 'employeeStatus' ? String(value).split(',').map(code => labels[code] ?? code).join(', ') : value
  }
  info.addRows([
    ['Export Master Karyawan', 'HRIS RSIA'], ['Waktu Export (WIB)', timestamp], ['Dibuat Oleh', safeSpreadsheetText(generatedBy)],
    ['Jumlah Karyawan', rows.length], ['Cakupan', 'Seluruh hasil filter dan akses site pengguna, semua halaman.'],
    ['Kontrak Terakhir', 'Kontrak dengan tanggal mulai paling baru, selain kontrak yang dibatalkan.'],
    ['Dokumen', 'Tautan foto KTP/KK memakai dokumen ACTIVE terbaru. Data yang belum tersedia kosong.'],
    ...Object.entries(filters).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [filterNames[key] ?? key, safeSpreadsheetText(filterValue(key, value))]),
  ])
  info.getRow(1).font = { bold: true }
  return workbook
}
