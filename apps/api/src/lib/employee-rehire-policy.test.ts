import { expect, it } from 'vitest'
import { assertEmployeeRehireAllowed } from './employee-rehire-policy.js'

it('supports a third employment period through the latest resigned period', () => {
  const first = { id: 1, employeeStatus: 'RESIGNED', resignDate: '2025-12-01', previousEmployeeId: null }
  const second = { id: 2, employeeStatus: 'RESIGNED', resignDate: '2026-12-01', previousEmployeeId: 1 }
  expect(() => assertEmployeeRehireAllowed({ source: second, periods: [first, second], joinDate: '2026-12-07', confirmation: 'TEST-SECOND', employeeNumber: 'TEST-SECOND' })).not.toThrow()
})
it('does not allow branching from an earlier resigned period even when its child resigned', () => {
  const first = { id: 1, employeeStatus: 'RESIGNED', resignDate: '2025-12-01', previousEmployeeId: null }
  const second = { id: 2, employeeStatus: 'RESIGNED', resignDate: '2026-12-01', previousEmployeeId: 1 }
  expect(() => assertEmployeeRehireAllowed({ source: first, periods: [first, second], joinDate: '2026-12-07', confirmation: 'TEST-FIRST', employeeNumber: 'TEST-FIRST' })).toThrow('sudah didaftarkan')
})
it('rejects a sibling with an unknown boundary instead of guessing a gap', () => {
  const first = { id: 1, employeeStatus: 'RESIGNED', resignDate: null, previousEmployeeId: null }
  const second = { id: 2, employeeStatus: 'RESIGNED', resignDate: '2026-12-01', previousEmployeeId: 1 }
  expect(() => assertEmployeeRehireAllowed({ source: second, periods: [first, second], joinDate: '2026-12-07', confirmation: 'TEST-SECOND', employeeNumber: 'TEST-SECOND' })).toThrow('setelah tanggal resign')
})
it('keeps every new Training/Borong phase after the previous employment, even when join date is later', () => {
  const source = { id: 1, employeeStatus: 'RESIGNED', resignDate: '2026-12-01', previousEmployeeId: null }
  const input = { source, periods: [source], joinDate: '2026-12-07', confirmation: 'TEST', employeeNumber: 'TEST' }
  expect(() => assertEmployeeRehireAllowed({ ...input, joinDateTraining: '2026-12-01' })).toThrow('Tanggal fase')
  expect(() => assertEmployeeRehireAllowed({ ...input, joinDateTraining: '2026-12-02', joinDateBorong: '2026-12-07' })).not.toThrow()
})
