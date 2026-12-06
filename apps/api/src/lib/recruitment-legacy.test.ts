import { describe, expect, it } from 'vitest'
import { jeparaRefreshSourceHash, klatenLegacySourceHash, klatenRefreshSourceHash, semarangRefreshSourceHash } from './employee-archive-policy.js'
import { recruitmentLegacy, recruitmentLegacyDefaults, recruitmentLegacyNumber, recruitmentFile, recruitmentMissingFields } from './recruitment-legacy.js'

const legacy = (number = 'PSLO-9901-01001') => ({
  sourceHash: klatenLegacySourceHash,
  sourceEmployee: { employee_number:number, notes:JSON.stringify({legacyImport:{sourceHash:klatenLegacySourceHash}}),
    join_date:'2025-06-21',join_date_training:'2025-06-01',join_date_borong:'2025-06-21',bank_name:'Bank Contoh' },
})

describe('trusted recruitment legacy provenance', () => {
  it('accepts exact approved source and requires the original employee provenance', () => {
    expect(recruitmentLegacy(JSON.stringify(legacy()))).toBeDefined()
    for (const value of [null,'bad json',{}, {...legacy(),sourceHash:'other'}, {...legacy(),sourceEmployee:{notes:'catatan'}}]) expect(recruitmentLegacy(value)).toBeUndefined()
  })
  it('reuses valid original numbers while placeholders receive a fresh normal number', () => {
    expect(recruitmentLegacyNumber(legacy())).toBe('PSLO-9901-01001')
    expect(recruitmentLegacyNumber(legacy('LEG-KLT-1234'))).toBeNull()
    expect(recruitmentLegacyNumber(legacy('PSLO-invalid'))).toBeNull()
  })
  it('accepts the new recruitment sheet only with matching source row and nested provenance', () => {
    const origin = {sourceHash:klatenRefreshSourceHash,sourceSheet:'REKRUTMEN',sourceRow:4}
    const refresh = {...origin,sourceEmployee:{employee_number:null,bank_name:'Bank Contoh',notes:JSON.stringify({legacyImport:origin})}}
    expect(recruitmentLegacy(refresh)).toBeDefined()
    expect(recruitmentLegacyNumber(refresh)).toBeNull()
    expect(recruitmentLegacyDefaults(refresh)).toEqual(expect.objectContaining({bankName:'Bank Contoh',joinDate:null}))
    for (const change of [{sourceSheet:'DATABASE KARYAWAN'},{sourceRow:5},{sourceRow:'4'},{sourceRow:1},{sourceHash:klatenLegacySourceHash}]) {
      expect(recruitmentLegacy({...refresh,...change})).toBeUndefined()
    }
    expect(recruitmentLegacy({...refresh,sourceEmployee:{notes:JSON.stringify({legacyImport:{...origin,sourceSheet:'DATABASE KARYAWAN'}})}})).toBeUndefined()
    expect(recruitmentLegacy({...refresh,sourceEmployee:{notes:JSON.stringify({legacyImport:{...origin,sourceHash:'other'}})}})).toBeUndefined()
  })
  it('recognizes reviewed Jepara candidates and rejects held rows or altered provenance', () => {
    const origin = { sourceHash: jeparaRefreshSourceHash, sourceSheet: 'REKRUTMEN', sourceRow: 558 }
    const candidate = { ...origin, sourceEmployee: { city: 'JEPARA', notes: JSON.stringify({ legacyImport: origin }) } }
    expect(recruitmentLegacy(candidate)).toBeDefined()
    expect(recruitmentLegacyDefaults(candidate)).toEqual(expect.objectContaining({ city: 'JEPARA', joinDate: null }))
    for (const row of [1, 559, '558']) {
      const changed = { ...origin, sourceRow: row }
      expect(recruitmentLegacy({ ...changed, sourceEmployee: { notes: JSON.stringify({ legacyImport: changed }) } })).toBeUndefined()
    }
    expect(recruitmentLegacy({ ...candidate, sourceSheet: 'DATABASE KARYAWAN' })).toBeUndefined()
    expect(recruitmentLegacyNumber(candidate)).toBeNull()
  })
  it('preserves personal defaults but does not infer actual employment dates from unverified archives', () => {
    expect(recruitmentLegacyDefaults(legacy())).toEqual(expect.objectContaining({bankName:'Bank Contoh',joinDate:null,joinDateTraining:null,joinDateBorong:null}))
    expect(recruitmentLegacyDefaults(null)).toEqual({})
  })
  it('recognizes reviewed Semarang candidates only within the source sheet range', () => {
    const make = (row: number | string, sheet = 'REKRUTMEN') => {
      const origin = { sourceHash: semarangRefreshSourceHash, sourceSheet: sheet, sourceRow: row }
      return { ...origin, sourceEmployee: { city: 'SEMARANG', notes: JSON.stringify({ legacyImport: origin }) } }
    }
    expect(recruitmentLegacy(make(2))).toBeDefined()
    expect(recruitmentLegacy(make(418))).toBeDefined()
    expect(recruitmentLegacyDefaults(make(2))).toEqual(expect.objectContaining({ city: 'SEMARANG', joinDate: null }))
    for (const invalid of [make(1), make(419), make('2'), make(2, 'DATABASE KARYAWAN')]) expect(recruitmentLegacy(invalid)).toBeUndefined()
  })
  it('exposes canonical Drive preview without fake uploaded metadata', () => {
    expect(recruitmentFile({uid:'doc',kind:'KTP',externalUrl:'https://drive.google.com/open?id=abcdefghijk'})).toEqual(expect.objectContaining({sourceType:'GOOGLE_DRIVE',previewUrl:'https://drive.google.com/file/d/abcdefghijk/preview',externalUrl:'https://drive.google.com/file/d/abcdefghijk/view',sizeBytes:0}))
    expect(recruitmentFile({uid:'file',kind:'PHOTO',mimeType:'image/jpeg',sizeBytes:10})).toEqual(expect.objectContaining({sourceType:'UPLOAD',externalUrl:null,previewUrl:null,sizeBytes:10}))
  })
  it('reports unknown core fields as missing, without inventing privacy consent', () => {
    expect(recruitmentMissingFields({nationalIdNumber:'1234567890123456',phone:'080000000'})).toEqual(['familyCardNumber','gender','birthPlace','birthDate','educationLevel','address'])
  })
})
