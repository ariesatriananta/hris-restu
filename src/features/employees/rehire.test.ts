import { describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/lib/api-client'
import { rehireEmployee } from './data/http-employee-repository'
import type { Employee, EmployeeInput } from './domain'
import { employeeRehireDefaults } from './rehire'

const source: Employee = {
  uid: 'old-employee',
  employeeNumber: 'DEMO-OLD',
  barcode: 'DEMO-OLD',
  fullName: 'KARYAWAN UJI',
  employeeType: 'TRAINING',
  employeeStatus: 'RESIGNED',
  site: 'JEPARA',
  gender: 'FEMALE',
  maritalStatus: 'SINGLE',
  joinDate: '2026-01-01',
  resignDate: '2026-06-30',
  resignReason: 'Alasan uji',
  permanentDate: '2026-03-01',
  joinDateTraining: '2026-01-01',
  joinDateBorong: '2026-02-01',
  department: 'Departemen lama',
  position: 'Jabatan lama',
  productionModuleSectionUid: 'section-old',
  isPocokan: true,
  originFactory: 'Pabrik lama',
  nationalIdNumber: '0000000000000001',
  email: 'demo@example.invalid',
  educationLevel: 'SENIOR_SECONDARY',
  notes: 'Catatan periode lama',
  photo: {
    uid: 'old-photo',
    originalName: 'demo.png',
    mimeType: 'image/png',
    sizeBytes: 1,
  },
}

describe('employee rehire', () => {
  it('prefills identity but starts fresh employment without changing the source', () => {
    const before = structuredClone(source)
    const defaults = employeeRehireDefaults(source)
    expect(defaults).toMatchObject({
      fullName: source.fullName,
      nationalIdNumber: source.nationalIdNumber,
      email: source.email,
      gender: 'PEREMPUAN',
      maritalStatus: 'BELUM_KAWIN',
      employeeStatus: 'INACTIVE',
      joinDate: null,
      isPocokan: false,
    })
    for (const key of [
      'uid',
      'employeeNumber',
      'barcode',
      'resignDate',
      'resignReason',
      'permanentDate',
      'joinDateTraining',
      'joinDateBorong',
      'department',
      'position',
      'productionModuleSectionUid',
      'photo',
      'notes',
      'originFactory',
    ]) {
      expect(defaults).not.toHaveProperty(key)
    }
    expect(source).toEqual(before)
  })

  it('remembers the new UID before a follow-up read fails, so upload retries reuse it', async () => {
    const post = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValue({ data: { uid: 'new-employee' } })
    const get = vi
      .spyOn(apiClient, 'get')
      .mockRejectedValue(new Error('Read failed'))
    const persisted = vi.fn()
    const input: EmployeeInput = {
      fullName: source.fullName,
      site: 'JEPARA',
      gender: 'PEREMPUAN',
      employeeType: 'BORONGAN',
      employeeStatus: 'INACTIVE',
      educationLevel: 'SENIOR_SECONDARY',
      joinDate: '2026-07-01',
    }
    try {
      await expect(
        rehireEmployee(source.uid, input, source.employeeNumber, persisted)
      ).rejects.toThrow('Read failed')
      expect(post).toHaveBeenCalledWith(`/employees/${source.uid}/rehire`, {
        employee: input,
        confirmation: source.employeeNumber,
      })
      expect(persisted).toHaveBeenCalledWith('new-employee')
    } finally {
      post.mockRestore()
      get.mockRestore()
    }
  })
})
