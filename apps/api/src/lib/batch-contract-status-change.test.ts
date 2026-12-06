import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthContext } from '../middleware/authenticate.js'

const db = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn(), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() }))
vi.mock('../db.js', () => ({ pool: { getConnection: async () => db } }))
import { batchContractStatusChange, batchContractStatusChangeInput } from './batch-contract-status-change.js'

const auth = { id: 1, roles: ['HR'], siteAccess: ['JEPARA'] } as AuthContext
const uid = (id: number) => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`
const item = (id: number, action: 'RESIGN' | 'TERMINATE' = 'RESIGN', effectiveDate = '2026-12-05') => ({
  contractUid: uid(id), action, effectiveDate, reason: 'Alasan demo sintetis',
})

describe('batch Resign / PHK real lifecycle with transactional connection', () => {
  let contracts: Array<Record<string, unknown>>
  let writes: string[]
  let committed: string[]
  let savepoint: string[]
  let blocked: number | undefined
  let newerContract: boolean
  let assistanceBlocked: boolean
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-05T05:00:00Z'))
    writes = []; committed = []; savepoint = []; blocked = undefined
    newerContract = false
    assistanceBlocked = false
    contracts = [1, 2].map((id) => ({ id, uid: uid(id), employee_id: id,
      status: 'ACTIVE', employeeStatus: 'ACTIVE', site: 'JEPARA', siteId: 1,
      start_date: '2026-01-01', end_date: '2026-12-31', endDate: '2026-12-31',
      contractStartDate: '2026-01-01', contractEndDate: '2026-12-31',
      employeeUid: uid(id + 10), contractType: 'PKWT', employeeType: 'BORONGAN',
    }))
    db.commit.mockImplementation(async () => { committed = [...writes] })
    db.rollback.mockImplementation(async () => { writes = [] })
    db.execute.mockImplementation(async (sql: string, params: unknown[]) => {
      expect((sql.match(/\?/g) ?? []).length).toBe(params.length)
      writes.push(sql)
      return [{ affectedRows: 1 }]
    })
    db.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql === 'SELECT id FROM employees WHERE id=? FOR UPDATE') return [[{ id: 1 }]]
      if (sql.includes('SELECT uid FROM employee_site_assistances')) return [assistanceBlocked ? [{ uid: uid(99) }] : []]
      if (sql.startsWith('SAVEPOINT')) { savepoint = [...writes]; return [] }
      if (sql.startsWith('ROLLBACK TO SAVEPOINT')) { writes = [...savepoint]; return [] }
      if (sql.includes('SELECT DISTINCT e.id')) return [contracts.map((c) => ({ id: c.employee_id }))]
      if (sql.includes('SELECT uid,employee_id')) return [contracts.filter((c) => params.includes(c.uid))]
      if (sql.includes('WHERE c.uid=?')) return [contracts.filter((c) => c.uid === params[0])]
      if (sql.includes('FROM scheduled_employee_mutations')) return [[]]
      if (sql.includes('FROM scheduled_employee_status_changes')) return [params[0] === blocked ? [{ id: 9 }] : []]
      if (sql.includes('JOIN scheduled_employee_mutations')) return [[]]
      if (sql.includes('FROM employee_contracts') && sql.includes('start_date>?')) return [newerContract ? [{ id: 99 }] : []]
      if (sql.includes('FROM employee_contracts') && sql.includes("status='ACTIVE'")) return [[]]
      if (sql.includes('FROM employees e')) return [[{ id: params[0], currentStatus: 'ACTIVE', current_site_id: 1,
        employee_type_id: 1, current_department_id: null, current_position_id: null, current_work_group_id: null,
        current_production_module_section_id: null }]]
      if (sql.includes('SELECT id FROM employee_statuses')) return [[{ id: params[0] === 'RESIGNED' ? 2 : 3 }]]
      if (sql.includes('FROM employee_employment_histories')) return [sql.includes('effective_from>?') ? [] : [{ id: 4, effectiveFrom: '2026-01-01' }]]
      throw new Error(`Unhandled synthetic SQL: ${sql}`)
    })
  })
  afterEach(() => vi.useRealTimers())

  it.each(['2026-12-05', '2026-12-07'])('blocks ending employment during perbantuan from %s before any write', async effectiveDate => {
    assistanceBlocked = true
    await expect(batchContractStatusChange([item(1, 'RESIGN', effectiveDate)], auth, false)).rejects.toMatchObject({ status: 409 })
    expect(db.execute).not.toHaveBeenCalled()
    expect(db.commit).not.toHaveBeenCalled()
    expect(db.rollback).toHaveBeenCalledOnce()
  })
  it('commits mixed immediate ACTIVE and EXPIRED closure once and preserves expired contract', async () => {
    contracts[1].status = 'EXPIRED'; contracts[1].end_date = '2026-12-04'
    const result = await batchContractStatusChange([item(1), item(2, 'TERMINATE')], auth, false)
    expect(result).toMatchObject({ processed: [{ status: 'APPLIED' }, { status: 'APPLIED' }] })
    expect(db.commit).toHaveBeenCalledOnce(); expect(db.rollback).not.toHaveBeenCalled()
    expect(committed.filter((sql) => sql.includes('UPDATE employees SET'))).toHaveLength(2)
    expect(committed.filter((sql) => sql.includes('UPDATE employee_contracts SET'))).toHaveLength(1)
    expect(committed.filter((sql) => sql.includes('INSERT INTO audit_logs')).length).toBeGreaterThanOrEqual(3)
  })
  it('rolls all earlier lifecycle and audit writes back when a later employee becomes invalid', async () => {
    blocked = 2
    await expect(batchContractStatusChange([item(1), item(2)], auth, false)).rejects.toMatchObject({ status: 409 })
    expect(db.execute).toHaveBeenCalled(); expect(writes).toEqual([]); expect(committed).toEqual([])
    expect(db.rollback).toHaveBeenCalledOnce(); expect(db.commit).not.toHaveBeenCalled()
  })
  it('preview reports all rows and persists no lifecycle, schedule or audit writes', async () => {
    contracts[1].status = 'EXPIRED'
    const result = await batchContractStatusChange([item(1), item(2, 'TERMINATE', '2026-12-07')], auth, true)
    expect(result).toMatchObject({ canSubmit: false, items: [{ valid: true }, { valid: false, mode: 'SCHEDULED' }] })
    expect(writes).toEqual([]); expect(committed).toEqual([]); expect(db.commit).not.toHaveBeenCalled()
    expect(db.query.mock.calls.filter(([sql]) => sql.startsWith('ROLLBACK TO SAVEPOINT'))).toHaveLength(2)
  })
  it('creates future schedules with audit without changing profile or contract today', async () => {
    const result = await batchContractStatusChange([item(1, 'RESIGN', '2026-12-07')], auth, false)
    expect(result).toMatchObject({ processed: [{ status: 'SCHEDULED', scheduledUid: expect.any(String) }] })
    expect(committed.some((sql) => sql.includes('INSERT INTO scheduled_employee_status_changes'))).toBe(true)
    expect(committed.some((sql) => sql.includes('UPDATE employees') || sql.includes('UPDATE employee_contracts'))).toBe(false)
  })
  it('rejects forbidden site before any write and previews it as an invalid row', async () => {
    contracts[0].site = 'KLATEN'
    await expect(batchContractStatusChange([item(1)], auth, false)).rejects.toMatchObject({ status: 403 })
    expect(db.execute).not.toHaveBeenCalled()
    expect(await batchContractStatusChange([item(1)], auth, true)).toMatchObject({ canSubmit: false, items: [{ valid: false, error: 'Akses site ditolak.' }] })
  })
  it('rejects duplicate employees even when distinct source contracts were selected', async () => {
    contracts[1].employee_id = 1
    await expect(batchContractStatusChange([item(1), item(2)], auth, false)).rejects.toMatchObject({ status: 422 })
    expect(db.execute).not.toHaveBeenCalled()
  })
  it('blocks an older source contract with a newer noncancelled contract before writing', async () => {
    newerContract = true
    await expect(batchContractStatusChange([item(1)], auth, false)).rejects.toMatchObject({ status: 409 })
    expect(db.execute).not.toHaveBeenCalled()
  })
  it('rejects past dates and scheduled dates beyond contract end', async () => {
    await expect(batchContractStatusChange([item(1, 'RESIGN', '2026-12-04')], auth, false)).rejects.toMatchObject({ status: 422 })
    await expect(batchContractStatusChange([item(1, 'RESIGN', '2027-01-01')], auth, false)).rejects.toMatchObject({ status: 422 })
    expect(db.execute).not.toHaveBeenCalled()
  })
  it('rechecks preview success at execution time', async () => {
    expect(await batchContractStatusChange([item(1)], auth, true)).toMatchObject({ canSubmit: true })
    contracts[0].employeeStatus = 'RESIGNED'
    await expect(batchContractStatusChange([item(1)], auth, false)).rejects.toMatchObject({ status: 409 })
    expect(db.commit).not.toHaveBeenCalled()
  })
  it('enforces 50 rows, unique contract UIDs and required reasons', () => {
    expect(batchContractStatusChangeInput.safeParse({ items: Array.from({ length: 51 }, (_, i) => item(i)) }).success).toBe(false)
    expect(batchContractStatusChangeInput.safeParse({ items: [item(1), item(1)] }).success).toBe(false)
    expect(batchContractStatusChangeInput.safeParse({ items: [{ ...item(1), reason: ' ' }] }).success).toBe(false)
    expect(batchContractStatusChangeInput.safeParse({ items: [item(1)] }).success).toBe(true)
  })
})
