import type { PoolConnection } from 'mysql2/promise'
import { describe, expect, it, vi } from 'vitest'
import { claimEmployeeIdentityKeys, lockEmployeeIdentity } from './employee-identity.js'

function registry() {
  const owners = new Map<string, string>()
  const connection = {
    execute: vi.fn(async (_sql: string, values: string[]) => {
      const key = `${values[0]}:${values[1]}`
      if (!owners.has(key)) owners.set(key, values[2])
      return [{ affectedRows: 1 }]
    }),
    query: vi.fn(async (_sql: string, values: string[]) => {
      const identityUid = owners.get(`${values[0]}:${values[1]}`)
      return [identityUid ? [{ identityUid }] : []]
    }),
  }
  return { owners, connection, conn: connection as unknown as PoolConnection }
}

describe('employee identity ownership', () => {
  it('normalizes email and allows identifiers reused only within the same lineage', async () => {
    const { conn, owners } = registry()
    await claimEmployeeIdentityKeys(conn, { identityUid: 'root-a', nationalIdNumber: ' 1234567890123456 ', email: ' DEMO@EXAMPLE.INVALID ' })
    await claimEmployeeIdentityKeys(conn, { identityUid: 'root-a', nationalIdNumber: '1234567890123456', email: 'demo@example.invalid' })
    expect([...owners]).toEqual([['NIK:1234567890123456', 'root-a'], ['EMAIL:demo@example.invalid', 'root-a']])
  })

  it('retains corrected historical identifiers and rejects their reuse by another identity', async () => {
    const { conn, owners } = registry()
    await claimEmployeeIdentityKeys(conn, { identityUid: 'root-a', email: 'old@example.invalid' })
    await claimEmployeeIdentityKeys(conn, { identityUid: 'root-a', email: 'new@example.invalid' })
    await expect(claimEmployeeIdentityKeys(conn, { identityUid: 'root-b', email: 'old@example.invalid' })).rejects.toMatchObject({ status: 409 })
    expect(owners.size).toBe(2)
    expect(owners.get('EMAIL:old@example.invalid')).toBe('root-a')
  })

  it('keeps exactly one owner when two registrations interleave', async () => {
    // This fake models atomic INSERT uniqueness; real lock waiting is an InnoDB guarantee.
    const { conn, owners } = registry()
    const results = await Promise.allSettled(['root-a', 'root-b'].map(identityUid =>
      claimEmployeeIdentityKeys(conn, { identityUid, nationalIdNumber: '1234567890123456' })
    ))
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
    expect(owners.size).toBe(1)
  })

  it('does not claim blank values or release anything when values are cleared', async () => {
    const { conn, connection } = registry()
    await claimEmployeeIdentityKeys(conn, { identityUid: 'root-a', nationalIdNumber: ' ', email: null })
    expect(connection.execute).not.toHaveBeenCalled()
  })

  it('locks the original employee and fails closed if that root was deleted', async () => {
    const query = vi.fn().mockResolvedValueOnce([[{ uid: 'root-a' }]]).mockResolvedValueOnce([[]])
    const conn = { query } as unknown as PoolConnection
    await lockEmployeeIdentity(conn, 'root-a')
    expect(query).toHaveBeenCalledWith('SELECT uid FROM employees WHERE uid=? FOR UPDATE', ['root-a'])
    await expect(lockEmployeeIdentity(conn, 'root-a')).rejects.toMatchObject({ status: 409 })
  })
})
