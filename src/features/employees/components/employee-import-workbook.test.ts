import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  buildEmployeeImportValidationWorkbook,
  employeeImportTemplateHeaders,
  parseEmployeeImportWorkbook,
} from './employee-import-workbook'

describe('employee import workbook', () => {
  it('membaca header bertanda wajib dan tetap menerima template lama', async () => {
    for (const headers of [
      employeeImportTemplateHeaders,
      employeeImportTemplateHeaders.map((header) => header.replace(/ \*$/, '')),
      employeeImportTemplateHeaders.filter(
        (header) => header !== 'EMPLOYEE_ID'
      ),
      employeeImportTemplateHeaders.filter(
        (header) =>
          !['EMPLOYEE_ID', 'IS_POCOKAN', 'ORIGIN_FACTORY'].includes(header)
      ),
    ]) {
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.aoa_to_sheet([
          headers,
          headers.map((header) =>
            header.startsWith('FULL_NAME') ? 'SITI AMINAH' : ''
          ),
        ]),
        'Karyawan'
      )
      const buffer = XLSX.write(workbook, {
        bookType: 'xlsx',
        type: 'array',
      })
      const rows = await parseEmployeeImportWorkbook(
        new File([buffer], 'karyawan.xlsx')
      )
      expect(rows[0].fullName).toBe('SITI AMINAH')
      expect(rows[0].isPocokan).toBeUndefined()
      expect(rows[0].originFactory).toBeUndefined()
    }
  })

  it('membaca penanda Pocokan Ya/Tidak dan boolean Excel tanpa menghilangkan false', async () => {
    const workbook = XLSX.utils.book_new()
    const flags = ['Ya', 'Tidak', true, false, '']
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        employeeImportTemplateHeaders,
        ...flags.map((flag, index) =>
          employeeImportTemplateHeaders.map((header) => {
            if (header.startsWith('FULL_NAME'))
              return `KARYAWAN DEMO ${index + 1}`
            if (header === 'IS_POCOKAN') return flag
            if (header === 'ORIGIN_FACTORY' && index === 0)
              return ' PABRIK DEMO '
            return ''
          })
        ),
      ]),
      'Karyawan'
    )
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const rows = await parseEmployeeImportWorkbook(
      new File([buffer], 'pocokan.xlsx')
    )
    expect(rows.map((row) => row.isPocokan)).toEqual([
      'Ya',
      'Tidak',
      'true',
      'false',
      undefined,
    ])
    expect(rows[0].originFactory).toBe('PABRIK DEMO')
    expect(rows[1].originFactory).toBeUndefined()
  })

  it('tetap menolak template lama yang kehilangan header selain kolom opsional', async () => {
    const headers = employeeImportTemplateHeaders.filter(
      (header) => !['PHONE', 'IS_POCOKAN', 'ORIGIN_FACTORY'].includes(header)
    )
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        headers,
        headers.map((header) =>
          header.startsWith('FULL_NAME') ? 'KARYAWAN DEMO' : ''
        ),
      ]),
      'Karyawan'
    )
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    await expect(
      parseEmployeeImportWorkbook(new File([buffer], 'tidak-lengkap.xlsx'))
    ).rejects.toThrow('Header template tidak lengkap: PHONE')
  })

  it('mengubah tanggal DD/MM/YYYY menjadi ISO sebelum validasi server', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        employeeImportTemplateHeaders,
        employeeImportTemplateHeaders.map((header) => {
          if (header.startsWith('FULL_NAME')) return 'SITI AMINAH'
          if (header.startsWith('JOIN_DATE')) return '03/09/2026'
          if (header.startsWith('BIRTH_DATE')) return '15/01/1995'
          return ''
        }),
      ]),
      'Karyawan'
    )
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const rows = await parseEmployeeImportWorkbook(
      new File([buffer], 'karyawan.xlsx')
    )
    expect(rows[0].joinDate).toBe('2026-09-03')
    expect(rows[0].birthDate).toBe('1995-01-15')
  })

  it('mempertahankan tanggal kalender dari serial Excel tanpa bergeser timezone', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        employeeImportTemplateHeaders,
        employeeImportTemplateHeaders.map((header) => {
          if (header.startsWith('FULL_NAME')) return 'SITI AMINAH'
          if (header.startsWith('JOIN_DATE')) return 46284
          return ''
        }),
      ]),
      'Karyawan'
    )
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const rows = await parseEmployeeImportWorkbook(
      new File([buffer], 'karyawan.xlsx')
    )

    expect(rows[0].joinDate).toBe('2026-09-19')
  })

  it('membaca ID karyawan lama dan tetap mengizinkan ID kosong', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        employeeImportTemplateHeaders,
        employeeImportTemplateHeaders.map((header) => {
          if (header === 'EMPLOYEE_ID') return 'LEGACY-00017'
          if (header.startsWith('FULL_NAME')) return 'SITI AMINAH'
          return ''
        }),
        employeeImportTemplateHeaders.map((header) =>
          header.startsWith('FULL_NAME') ? 'BUDI SANTOSO' : ''
        ),
      ]),
      'Karyawan'
    )
    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const rows = await parseEmployeeImportWorkbook(
      new File([buffer], 'karyawan.xlsx')
    )
    expect(rows[0]).toMatchObject({
      employeeNumber: 'LEGACY-00017',
      fullName: 'SITI AMINAH',
    })
    expect(rows[1]).toMatchObject({ fullName: 'BUDI SANTOSO' })
    expect(rows[1].employeeNumber).toBeUndefined()
  })

  it('membuat hasil validasi yang dapat diperbaiki dan diunggah ulang', async () => {
    const workbook = buildEmployeeImportValidationWorkbook(
      [
        {
          fullName: 'SITI AMINAH',
          employeeType: 'BORONGAN',
          isPocokan: 'Ya',
          originFactory: 'PABRIK DEMO',
        },
      ],
      {
        rows: [
          {
            rowNumber: 2,
            valid: false,
            issues: ['SITE_CODE wajib diisi.'],
          },
        ],
      }
    )
    const sheet = workbook.Sheets.Karyawan
    expect(sheet.A1.v).toBe('EMPLOYEE_ID')
    expect(employeeImportTemplateHeaders).toContain('IS_POCOKAN')
    expect(employeeImportTemplateHeaders).toContain('ORIGIN_FACTORY')
    const statusColumn = XLSX.utils.encode_col(
      employeeImportTemplateHeaders.length + 1
    )
    const messageColumn = XLSX.utils.encode_col(
      employeeImportTemplateHeaders.length + 2
    )
    expect(sheet[`${statusColumn}2`].v).toBe('PERLU DIPERBAIKI')
    expect(sheet[`${messageColumn}2`].v).toBe('SITE_CODE wajib diisi.')

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const rows = await parseEmployeeImportWorkbook(
      new File([buffer], 'hasil-validasi.xlsx')
    )
    expect(rows[0]).toMatchObject({
      fullName: 'SITI AMINAH',
      employeeType: 'BORONGAN',
      isPocokan: 'Ya',
      originFactory: 'PABRIK DEMO',
    })
  })
})
