import type { Employee } from './domain'

// Copy identity/contact details only. Each employment starts its own onboarding.
export function employeeRehireDefaults(source: Employee): Partial<Employee> {
  return {
    fullName: source.fullName,
    nickname: source.nickname,
    gender:
      source.gender === 'MALE'
        ? 'LAKI-LAKI'
        : source.gender === 'FEMALE'
          ? 'PEREMPUAN'
          : source.gender,
    birthPlace: source.birthPlace,
    birthDate: source.birthDate,
    maritalStatus:
      source.maritalStatus === 'SINGLE'
        ? 'BELUM_KAWIN'
        : source.maritalStatus === 'MARRIED'
          ? 'KAWIN'
          : source.maritalStatus === 'DIVORCED'
            ? 'CERAI_HIDUP'
            : source.maritalStatus === 'WIDOWED'
              ? 'CERAI_MATI'
              : source.maritalStatus,
    religion: source.religion,
    educationLevel: source.educationLevel,
    nationalIdNumber: source.nationalIdNumber,
    familyCardNumber: source.familyCardNumber,
    address: source.address,
    rtrw: source.rtrw,
    kelurahan: source.kelurahan,
    kecamatan: source.kecamatan,
    city: source.city,
    province: source.province,
    postalCode: source.postalCode,
    phone: source.phone,
    email: source.email,
    emergencyContactName: source.emergencyContactName,
    emergencyContactPhone: source.emergencyContactPhone,
    emergencyContactRelation: source.emergencyContactRelation,
    taxNumber: source.taxNumber,
    bankName: source.bankName,
    bankAccountNumber: source.bankAccountNumber,
    bankAccountName: source.bankAccountName,
    bpjsHealthNumber: source.bpjsHealthNumber,
    bpjsEmploymentNumber: source.bpjsEmploymentNumber,
    site: source.site,
    employeeType: source.employeeType,
    employeeStatus: 'INACTIVE',
    isPocokan: false,
    joinDate: null,
  }
}
