import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { ApiError } from './errors.js'

// Call inside the caller's transaction. All members share the original employee UID.
export async function lockEmployeeIdentity(connection: PoolConnection, identityUid: string) {
  const [rows] = await connection.query<RowDataPacket[]>(
    'SELECT uid FROM employees WHERE uid=? FOR UPDATE', [identityUid]
  )
  if (!rows.length) throw new ApiError(409, 'Identitas karyawan tidak tersedia. Muat ulang data karyawan.')
}

// Claims are permanent: corrections and subsequent employment never release old keys.
// The unique key serializes simultaneous registrations, including across API instances.
export async function claimEmployeeIdentityKeys(
  connection: PoolConnection,
  input: { identityUid: string; nationalIdNumber?: string | null; email?: string | null }
) {
  const keys: Array<{ kind: 'NIK' | 'EMAIL'; value: string }> = []
  const nik = input.nationalIdNumber?.trim()
  const email = input.email?.trim().toLowerCase()
  if (nik) keys.push({ kind: 'NIK', value: nik })
  if (email) keys.push({ kind: 'EMAIL', value: email })
  // Stable order prevents two identifiers being claimed in opposite lock orders.
  for (const key of keys) {
    await connection.execute(
      `INSERT INTO employee_identity_keys(kind,value,identity_uid) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE identity_uid=identity_uid`,
      [key.kind, key.value, input.identityUid]
    )
    const [rows] = await connection.query<RowDataPacket[]>(
      'SELECT identity_uid identityUid FROM employee_identity_keys WHERE kind=? AND value=? FOR UPDATE',
      [key.kind, key.value]
    )
    if (!rows[0] || String(rows[0].identityUid) !== input.identityUid) {
      throw new ApiError(409, 'NIK atau email sudah terdaftar pada identitas karyawan lain. Gunakan alur Daftarkan Masuk Kembali dari data karyawan sebelumnya.')
    }
  }
}
