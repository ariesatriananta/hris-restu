import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { ApiError } from './errors.js'

type ExistingName = { fullName: string; nickname?: string | null }

function nameParts(value: string) {
  const clean = value.trim().replace(/\s+/gu, ' ')
  const match = /^(.*?)\s*\[([1-9]\d*)\]$/u.exec(clean)
  return {
    display: match ? match[1].trim() : clean,
    name: (match ? match[1].trim() : clean).toLowerCase(),
    sequence: match ? Number(match[2]) : 1,
  }
}

export function generateEmployeeNickname(fullName: string, existing: ExistingName[]) {
  const clean = fullName.trim().replace(/\s+/gu, ' ')
  const { name: target, display } = nameParts(clean)
  let highest = 0
  let matches = 0
  for (const row of existing) {
    const names = [nameParts(row.fullName), nameParts(row.nickname ?? '')]
      .filter(part => part.name === target)
    if (!names.length) continue
    matches++
    highest = Math.max(highest, ...names.map(part => part.sequence))
  }
  // Existing duplicate unnumbered names also occupy places in this group.
  const next = Math.max(highest, matches) + 1
  if (!Number.isSafeInteger(next)) {
    throw new ApiError(422, 'Nomor pembeda nama tidak valid. Periksa penomoran nama existing.')
  }
  const nickname = matches ? `${display} [${next}]` : display
  // Keep the complete name; never silently truncate an official name or suffix.
  if (Array.from(nickname).length > 100) {
    throw new ApiError(422, 'Nama operasional otomatis melebihi batas 100 karakter Nama Panggilan. Periksa nama lengkap sebelum menyimpan.')
  }
  return nickname
}

// Application creation only, inside the caller's transaction. The site row is
// the shared gate across registration, conversion, rehire and batch imports.
// Locks last until COMMIT/ROLLBACK; no schema change or migration hook needed.
export async function reserveEmployeeNickname(connection: PoolConnection, siteId: number, fullName: string) {
  await connection.query<RowDataPacket[]>('SELECT id FROM sites WHERE id=? FOR UPDATE', [siteId])
  // Locking reads see the latest committed rows even under REPEATABLE READ,
  // plus this transaction's earlier batch inserts. Include every status.
  const [rows] = await connection.query<RowDataPacket[]>(
    'SELECT full_name fullName,nickname FROM employees WHERE current_site_id=? FOR UPDATE',
    [siteId]
  )
  return generateEmployeeNickname(fullName, rows as Array<RowDataPacket & ExistingName>)
}
