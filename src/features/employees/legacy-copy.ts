import type { Employee } from './domain'

export type LegacyCopyEmployee = Pick<
  Employee,
  | 'uid'
  | 'fullName'
  | 'gender'
  | 'nationalIdNumber'
  | 'familyCardNumber'
  | 'birthPlace'
  | 'birthDate'
  | 'phone'
  | 'address'
  | 'rtrw'
  | 'kelurahan'
  | 'kecamatan'
  | 'city'
  | 'educationLevel'
> & { ktpUrl?: string; kkUrl?: string }

const education: Record<string, string> = {
  NO_SCHOOLING: 'TIDAK SEKOLAH',
  NOT_COMPLETED_PRIMARY: 'TIDAK TAMAT SD',
  PRIMARY: 'SD',
  JUNIOR_SECONDARY: 'SMP',
  SENIOR_SECONDARY: 'SMA/K',
  DIPLOMA_I_II: 'D1/D2',
  DIPLOMA_III: 'D3',
  DIPLOMA_IV_BACHELOR: 'S1',
  MASTER: 'S2',
  DOCTORATE: 'S3',
}
const clean = (value?: string | null) =>
  (value ?? '')
    .replace(/[\t\r\n]/g, ' ')
    .split('\0')
    .join(' ')
    .trim()
const upper = (value?: string | null) => clean(value).toLocaleUpperCase('id-ID')
const date = (value?: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ''
}
export function legacyCopyRows(
  employees: LegacyCopyEmployee[],
  copiedAt = new Date()
) {
  const timestamp = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .format(copiedAt)
    .replace(',', '')
  return employees.map((employee) => {
    const city = upper(employee.city).replace(/^(KABUPATEN|KAB\.?|KOTA)\s+/, '')
    return [
      timestamp,
      upper(employee.fullName),
      ['FEMALE', 'PEREMPUAN'].includes(employee.gender)
        ? 'PEREMPUAN'
        : 'LAKI-LAKI',
      clean(employee.nationalIdNumber),
      clean(employee.familyCardNumber),
      upper(employee.birthPlace),
      date(employee.birthDate),
      clean(employee.phone) || '-',
      upper(employee.address),
      clean(employee.rtrw),
      upper(employee.kelurahan),
      upper(employee.kecamatan),
      upper(employee.city),
      city ? (city === 'SEMARANG' ? 'SEMARANG' : 'NON') : '',
      education[employee.educationLevel ?? ''] ?? '',
      clean(employee.ktpUrl),
      clean(employee.kkUrl),
    ]
  })
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!
  )

export function legacyClipboardContent(rows: string[][]) {
  // HTML typed string cells preserve all ID digits and leading zeroes in Sheets/Excel.
  // Plain-text paste gets a text marker for identifiers and anything resembling a formula.
  const text = rows
    .map((row) =>
      row
        .map((value, index) =>
          value &&
          ([3, 4, 7, 9].includes(index) ||
            (/^[=+@-]/.test(value) && value !== '-'))
            ? `'${value}`
            : value
        )
        .join('\t')
    )
    .join('\r\n')
  const html = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table>${rows
    .map(
      (row) =>
        `<tr>${row
          .map(
            (value) =>
              `<td x:str style="mso-number-format:'\\@'" data-sheets-value="${escapeHtml(JSON.stringify({ 1: 2, 2: value }))}">${escapeHtml(value)}</td>`
          )
          .join('')}</tr>`
    )
    .join('')}</table></body></html>`
  return { text, html }
}

export async function writeLegacyClipboard(rows: string[][]) {
  const { text, html } = legacyClipboardContent(rows)
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ])
      return
    } catch {
      // Some browsers support text-only clipboard writes.
    }
  }
  await navigator.clipboard.writeText(text)
}
