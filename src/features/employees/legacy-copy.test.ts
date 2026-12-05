import { describe, expect, it } from 'vitest'
import {
  legacyClipboardContent,
  legacyCopyRows,
  type LegacyCopyEmployee,
} from './legacy-copy'

const employee: LegacyCopyEmployee = {
  uid: 'synthetic',
  fullName: 'Pegawai Dummy',
  gender: 'FEMALE',
  nationalIdNumber: '0000000000000001',
  familyCardNumber: '0000000000000002',
  birthPlace: 'Semarang',
  birthDate: '2000-02-03',
  phone: '081234000000',
  address: 'Alamat\nDummy\tBlok A',
  rtrw: '002/005',
  kelurahan: 'Desa Dummy',
  kecamatan: 'Kecamatan Dummy',
  city: 'Jepara',
  educationLevel: 'SENIOR_SECONDARY',
  ktpUrl: 'https://example.invalid/ktp',
  kkUrl: 'https://example.invalid/kk',
}
const now = new Date('2026-12-05T17:30:45Z')
describe('legacy employee spreadsheet copy', () => {
  it('produces exactly 17 ordered columns without a header and uses copy time in WIB', () => {
    expect(legacyCopyRows([employee], now)).toEqual([
      [
        '06/12/2026 00:30:45',
        'PEGAWAI DUMMY',
        'PEREMPUAN',
        '0000000000000001',
        '0000000000000002',
        'SEMARANG',
        '03/02/2000',
        '081234000000',
        'ALAMAT DUMMY BLOK A',
        '002/005',
        'DESA DUMMY',
        'KECAMATAN DUMMY',
        'JEPARA',
        'NON',
        'SMA/K',
        'https://example.invalid/ktp',
        'https://example.invalid/kk',
      ],
    ])
  })
  it('classifies KTP from address city, independent of birth place and current site', () => {
    for (const city of [
      'Semarang',
      'Kota Semarang',
      'KAB. SEMARANG',
      'KABUPATEN SEMARANG',
    ])
      expect(
        legacyCopyRows([{ ...employee, city, birthPlace: 'Demak' }], now)[0][13]
      ).toBe('SEMARANG')
    expect(legacyCopyRows([employee], now)[0][13]).toBe('NON')
    expect(legacyCopyRows([{ ...employee, city: undefined }], now)[0][13]).toBe(
      ''
    )
  })
  it('keeps missing values empty, uses a dash for missing phone, and maps education', () => {
    const rows = legacyCopyRows(
      [
        {
          ...employee,
          phone: '',
          educationLevel: 'NOT_COMPLETED_PRIMARY',
          birthDate: undefined,
          ktpUrl: '',
        },
      ],
      now
    )
    expect(rows[0][6]).toBe('')
    expect(rows[0][7]).toBe('-')
    expect(rows[0][14]).toBe('TIDAK TAMAT SD')
    expect(rows[0][15]).toBe('')
  })
  it('preserves string IDs in rich clipboard and protects row boundaries and formulas in plain text', () => {
    const rows = legacyCopyRows(
      [
        { ...employee, phone: '=1+1', fullName: '<script>Dummy</script>' },
        employee,
      ],
      now
    )
    const { text, html } = legacyClipboardContent(rows)
    expect(text.split('\r\n')).toHaveLength(2)
    expect(text.split('\r\n')[0].split('\t')).toHaveLength(17)
    expect(text).toContain("'0000000000000001")
    expect(text).toContain("'=1+1")
    const table = new DOMParser().parseFromString(html, 'text/html')
    const cells = table.querySelectorAll('td')
    expect(cells).toHaveLength(34)
    expect(JSON.parse(cells[3].getAttribute('data-sheets-value')!)).toEqual({
      1: 2,
      2: '0000000000000001',
    })
    expect(cells[3].textContent).toBe('0000000000000001')
    expect(table.querySelector('script')).toBeNull()
  })
})
