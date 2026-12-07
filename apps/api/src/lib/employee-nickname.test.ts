import { describe, expect, it, vi } from 'vitest'
import type { PoolConnection } from 'mysql2/promise'
import { generateEmployeeNickname, reserveEmployeeNickname } from './employee-nickname.js'

describe('employee operational nickname', () => {
  it('uses the complete name and normalizes case/whitespace only for comparison', () => {
    expect(generateEmployeeNickname(' Siti   Aminah ', [])).toBe('Siti Aminah')
    expect(generateEmployeeNickname('Siti Aminah', [{ fullName: ' SITI  AMINAH ' }])).toBe('Siti Aminah [2]')
    expect(generateEmployeeNickname('Siti Aminah', [{ fullName: 'Siti Aminahwati' }])).toBe('Siti Aminah')
  })

  it('reserves the highest existing suffix from either field without modifying existing data', () => {
    const existing = [
      { fullName: 'Siti Aminah', nickname: 'Aminah' },
      { fullName: 'SITI AMINAH [2]', nickname: 'Siti Aminah [7]' },
    ]
    const before = structuredClone(existing)
    expect(generateEmployeeNickname('Siti Aminah', existing)).toBe('Siti Aminah [8]')
    expect(existing).toEqual(before)
    expect(generateEmployeeNickname('Siti Aminah', [{ fullName: 'Siti Aminah [9]' }])).toBe('Siti Aminah [10]')
  })

  it('counts duplicate unnumbered names once per employee and avoids nested suffixes', () => {
    expect(generateEmployeeNickname('Siti Aminah', [
      { fullName: 'Siti Aminah', nickname: 'Siti Aminah' },
      { fullName: 'Siti Aminah' },
    ])).toBe('Siti Aminah [3]')
    expect(generateEmployeeNickname('Siti Aminah [2]', [{ fullName: 'Siti Aminah [2]' }])).toBe('Siti Aminah [3]')
  })

  it('also avoids an occupied nickname belonging to a different full name', () => {
    expect(generateEmployeeNickname('Siti Aminah', [{ fullName: 'Nama Lain', nickname: 'Siti Aminah [4]' }])).toBe('Siti Aminah [5]')
  })

  it('does not truncate names or silently overflow the schema/number range', () => {
    expect(generateEmployeeNickname('A'.repeat(100), [])).toHaveLength(100)
    expect(() => generateEmployeeNickname('A'.repeat(101), [])).toThrow('100 karakter')
    expect(() => generateEmployeeNickname('A'.repeat(100), [{ fullName: 'A'.repeat(100) }])).toThrow('100 karakter')
    expect(() => generateEmployeeNickname('Siti', [{ fullName: 'Siti [99999999999999999999999999]' }])).toThrow('Nomor pembeda')
  })

  it('locks the site first, then uses a current read for all statuses in that site', async () => {
    const query = vi.fn().mockResolvedValueOnce([[{ id: 2 }]])
      .mockResolvedValueOnce([[{ fullName: 'Siti Aminah [3]' }]])
    const connection = { query } as unknown as PoolConnection
    expect(await reserveEmployeeNickname(connection, 2, 'Siti Aminah')).toBe('Siti Aminah [4]')
    expect(query.mock.calls).toEqual([
      ['SELECT id FROM sites WHERE id=? FOR UPDATE', [2]],
      ['SELECT full_name fullName,nickname FROM employees WHERE current_site_id=? FOR UPDATE', [2]],
    ])
  })
})
