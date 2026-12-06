vi.mock('../lib/employee-site-assistance.js', () => ({ assertNoSiteAssistance: vi.fn().mockResolvedValue(undefined) }))
import express from 'express'
import type { AddressInfo } from 'node:net'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { errorHandler } from '../lib/errors.js'
import type { AuthContext } from '../middleware/authenticate.js'
import { productionFoundationRouter } from './production-foundation.js'

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
  beginTransaction: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  release: vi.fn(),
  audit: vi.fn(),
}))

const connection = {
  query: mocks.query,
  execute: mocks.execute,
  beginTransaction: mocks.beginTransaction,
  commit: mocks.commit,
  rollback: mocks.rollback,
  release: mocks.release,
}

const todayJakarta = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

vi.mock('../db.js', () => ({
  pool: {
    query: mocks.query,
    execute: mocks.execute,
    getConnection: vi.fn(async () => connection),
  },
}))
vi.mock('../lib/audit.js', () => ({ writeAudit: mocks.audit }))
vi.mock('../middleware/authenticate.js', () => ({
  authenticate: (
    _req: express.Request,
    _res: express.Response,
    next: express.NextFunction
  ) => next(),
  requirePermission:
    (permission: string) =>
    (
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      const context = res.locals.auth as AuthContext
      if (
        !context.roles.includes('SUPER_ADMIN') &&
        !context.permissions.includes(permission)
      ) {
        return res.status(403).json({ message: 'Izin ditolak.' })
      }
      next()
    },
}))

function auth(options: { permissions?: string[]; roles?: string[]; sites?: string[] } = {}): AuthContext {
  return {
    id: 7,
    uid: 'production-user',
    name: 'Production User',
    email: null,
    roles: options.roles ?? ['PRODUCTION_ADMIN'],
    permissions: options.permissions ?? ['production.view'],
    siteAccess: options.sites ?? ['JEPARA'],
  }
}

async function request(
  path: string,
  options: { method?: string; body?: unknown; auth?: AuthContext } = {}
) {
  const app = express()
  app.use(express.json())
  app.use((_req, res, next) => {
    res.locals.auth = options.auth ?? auth()
    next()
  })
  app.use('/api/production-structure', productionFoundationRouter)
  app.use(errorHandler)
  const server = app.listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  try {
    const port = (server.address() as AddressInfo).port
    return await fetch(`http://127.0.0.1:${port}/api/production-structure${path}`, {
      method: options.method ?? 'GET',
      headers: { 'content-type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    )
  }
}

describe('Production foundation API', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset())
    mocks.beginTransaction.mockResolvedValue(undefined)
    mocks.commit.mockResolvedValue(undefined)
    mocks.rollback.mockResolvedValue(undefined)
    mocks.release.mockReturnValue(undefined)
    mocks.execute.mockResolvedValue([{ affectedRows: 1, insertId: 1 }])
  })

  it('menolak pembacaan tanpa production.view sebelum query database', async () => {
    const response = await request('/work-units', {
      auth: auth({ permissions: [] }),
    })

    expect(response.status).toBe(403)
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('mengembalikan kontrak master Potongan Hasil Linting per site dan pekerjaan', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([[
        {
          uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          site: 'JEPARA', siteName: 'Jepara',
          sectionUid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          sectionCode: 'LINTING', sectionName: 'Linting',
          jobUid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          jobCode: 'BORONGAN-LINTING', jobName: 'Linting',
          percentage: '3.0000', effectiveFrom: '2026-10-01',
          effectiveTo: null, status: 'ACTIVE', notes: null,
        },
      ]])

    const response = await request('/quantity-deduction-policies?site=JEPARA')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      items: [{
        site: 'JEPARA', percentage: '3.0000', status: 'ACTIVE',
        job: { code: 'BORONGAN-LINTING' },
      }],
      total: 1,
    })
    expect(mocks.query.mock.calls[1]?.[0]).not.toContain('production_sections')
  })

  it('opsi kebijakan memuat site tanpa mensyaratkan bagian atau modul', async () => {
    mocks.query.mockResolvedValueOnce([[{site:'JEPARA',siteName:'Jepara'}]])
    const response=await request('/quantity-deduction-policies/options',{
      auth:auth({permissions:['production.view'],sites:['JEPARA']}),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({items:[{site:'JEPARA',siteName:'Jepara'}],jobCode:'BORONGAN-LINTING'})
    expect(mocks.query.mock.calls[0]?.[0]).not.toContain('production_module')
    expect(mocks.query.mock.calls[0]?.[1]).toEqual(['JEPARA'])
  })

  it('membuat policy hanya untuk job stabil BORONGAN-LINTING', async () => {
    mocks.query
      .mockResolvedValueOnce([[
        { siteId: 1, sectionId: 2, jobId: 3, sectionMapped: 1 },
      ]])
      .mockResolvedValueOnce([[]])

    const response = await request('/quantity-deduction-policies', {
      method: 'POST',
      auth: auth({ permissions: ['production.manage_master'], sites: ['JEPARA'] }),
      body: {
        site: 'JEPARA',
        percentage: '3',
        effectiveFrom: '2026-10-01',
      },
    })
    expect(response.status).toBe(201)
    expect(mocks.query.mock.calls[0]?.[0]).toContain("job.code='BORONGAN-LINTING'")
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO production_quantity_deduction_policies'),
      expect.arrayContaining(['3.0000'])
    )
    expect(mocks.commit).toHaveBeenCalledOnce()
    expect(mocks.query.mock.calls[1]?.[0]).not.toContain('production_section_id')
    expect(mocks.query.mock.calls[1]?.[1]).toEqual([1,3,'9999-12-31','2026-10-01'])
    expect(mocks.execute.mock.calls[0]?.[0]).not.toContain('production_section_id')
  })

  it('menolak periode policy aktif yang bertumpang-tindih', async () => {
    mocks.query
      .mockResolvedValueOnce([[
        { siteId: 1, sectionId: 2, jobId: 3, sectionMapped: 1 },
      ]])
      .mockResolvedValueOnce([[{ id: 9 }]])

    const response = await request('/quantity-deduction-policies', {
      method: 'POST',
      auth: auth({ permissions: ['production.manage_master'], sites: ['JEPARA'] }),
      body: {
        site: 'JEPARA',
        percentage: '2',
        effectiveFrom: '2026-10-15',
      },
    })
    expect(response.status).toBe(422)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
    expect(mocks.query.mock.calls[1]?.[0]).not.toContain('production_section_id')
  })

  it('menolak pengakhiran policy yang memperpanjang periode hingga menabrak policy lain', async () => {
    mocks.query.mockResolvedValueOnce([[{id:1}]])
      .mockResolvedValueOnce([[{id:5,uid:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',siteId:1,site:'JEPARA',sectionId:2,jobId:3,effectiveFrom:'2026-10-01',effectiveTo:'2026-10-14'}]])
      .mockResolvedValueOnce([[{id:6}]])
    const response=await request('/quantity-deduction-policies/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/deactivate',{
      method:'POST',auth:auth({permissions:['production.manage_master'],sites:['JEPARA']}),
      body:{effectiveTo:'2026-10-20',reason:'Mengakhiri kebijakan produksi.'},
    })
    expect(response.status).toBe(422)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
    expect(mocks.query.mock.calls[2]?.[0]).not.toContain('production_section_id')
    expect(mocks.query.mock.calls[2]?.[1]).toEqual([1,3,5,'2026-10-20','2026-10-01'])
  })

  it('menerima payload preview koreksi tanpa field penerapan final', async () => {
    mocks.query.mockResolvedValueOnce([[]])

    const response = await request(
      '/assignments/11111111-1111-4111-8111-111111111111/correction-preview',
      {
        method: 'POST',
        auth: auth({ permissions: ['production.manage_master'] }),
        body: {
          jobUid: '22222222-2222-4222-8222-222222222222',
          effectiveFrom: '2026-08-01',
          effectiveTo: null,
          isPrimary: true,
        },
      }
    )

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({
      message: 'Penugasan tidak ditemukan.',
    })
    expect(mocks.query).toHaveBeenCalledTimes(1)
  })

  it('mengizinkan koreksi penugasan menjadi tanpa tanggal akhir setelah kontrak habis', async () => {
    mocks.query
      .mockResolvedValueOnce([
        [
          {
            id: 31,
            employeeId: 42,
            jobId: 21,
            siteId: 1,
            site: 'SEMARANG',
            jobUid: '22222222-2222-4222-8222-222222222222',
            jobCode: 'BORONGAN-LINTING',
            jobName: 'Linting',
            effectiveFrom: '2026-08-01',
            effectiveTo: '2026-09-19',
            status: 'ACTIVE',
            isPrimary: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 21,
            uid: '22222222-2222-4222-8222-222222222222',
            code: 'BORONGAN-LINTING',
            name: 'Linting',
          },
        ],
      ])
      .mockResolvedValueOnce([[{ id: 11 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])

    const response = await request(
      '/assignments/11111111-1111-4111-8111-111111111111/correction-preview',
      {
        method: 'POST',
        auth: auth({
          permissions: ['production.manage_master'],
          sites: ['SEMARANG'],
        }),
        body: {
          jobUid: '22222222-2222-4222-8222-222222222222',
          effectiveFrom: '2026-08-01',
          effectiveTo: null,
          isPrimary: true,
        },
      }
    )

    expect(response.status).toBe(200)
    const historySql = String(mocks.query.mock.calls[2]?.[0])
    expect(historySql).toContain('later_history.site_id<>?')
    expect(await response.json()).toMatchObject({
      proposed: { effectiveFrom: '2026-08-01', effectiveTo: null },
      canApply: true,
    })
  })

  it('menghapus penugasan yang belum memiliki transaksi atau revisi', async () => {
    mocks.query
      .mockResolvedValueOnce([
        [
          {
            id: 31,
            employeeId: 42,
            jobId: 21,
            siteId: 1,
            site: 'JEPARA',
            employeeNumber: 'PKDS-001',
            employeeName: 'Siti',
            jobCode: 'LINTING',
            jobName: 'Linting',
            effectiveFrom: '2026-08-01',
            effectiveTo: null,
            status: 'ACTIVE',
            isPrimary: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([[{ revisionCount: 0, transactionCount: 0 }]])

    const response = await request(
      '/assignments/11111111-1111-4111-8111-111111111111/delete',
      {
        method: 'POST',
        auth: auth({ permissions: ['production.manage_master'] }),
        body: {
          reason: 'Penugasan tercatat ganda.',
          confirmation: 'HAPUS',
        },
      }
    )

    expect(response.status).toBe(204)
    expect(mocks.execute).toHaveBeenCalledWith(
      'DELETE FROM employee_job_assignments WHERE id=?',
      [31]
    )
    expect(mocks.audit).toHaveBeenCalledOnce()
    expect(mocks.commit).toHaveBeenCalledOnce()
  })

  it('memuat karyawan eligible beserta assignment tanpa fungsi JSON agregat', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            employeeId: 42,
            uid: '33333333-3333-4333-8333-333333333333',
            employeeNumber: 'J3108-001',
            fullName: 'Ariel Peterpan',
            site: 'JEPARA',
            employeeType: 'BORONGAN',
            productionSectionUid: '44444444-4444-4444-8444-444444444444',
            productionSectionCode: 'LINTING',
            productionSectionName: 'Linting',
            assignmentCount: 1,
            hasPrimary: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            employeeId: 42,
            uid: '55555555-5555-4555-8555-555555555555',
            jobUid: '66666666-6666-4666-8666-666666666666',
            jobCode: 'BORONGAN-LINTING',
            jobName: 'Linting',
            isPrimary: 1,
            unitUid: '77777777-7777-4777-8777-777777777777',
            unitCode: 'PCS',
            unitName: 'Pcs / Batang',
            decimalPrecision: 0,
            rateUid: '88888888-8888-4888-8888-888888888888',
            rateAmount: '925.0000',
            currency: 'IDR',
          },
        ],
      ])

    const response = await request(
      '/eligible-employees?site=JEPARA&asOf=2026-08-21&page=1&pageSize=20',
      { auth: auth({ sites: ['JEPARA'] }) }
    )

    expect(response.status).toBe(200)
    expect(mocks.query).toHaveBeenCalledTimes(3)
    expect(String(mocks.query.mock.calls[1]?.[0])).not.toContain('JSON_ARRAYAGG')
    expect(String(mocks.query.mock.calls[2]?.[0])).toContain(
      'a.employee_id IN (?)'
    )
    expect(mocks.query.mock.calls[2]?.[1]).toEqual([
      'JEPARA',
      '2026-08-21',
      '2026-08-21',
      42,
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
    ])
    const result = await response.json() as { items: Array<{ assignments: Array<Record<string, unknown>> }> }
    expect(result.items[0].assignments[0]).not.toHaveProperty('rate')
    expect(result).toMatchObject({
      total: 1,
      items: [
        {
          uid: '33333333-3333-4333-8333-333333333333',
          fullName: 'Ariel Peterpan',
          assignments: [
            {
              uid: '55555555-5555-4555-8555-555555555555',
              jobCode: 'BORONGAN-LINTING',
              isPrimary: true,
              unit: { code: 'PCS', decimalPrecision: 0 },
            },
          ],
        },
      ],
    })
  })

  it('membatasi readiness ke site milik Production Admin', async () => {
    mocks.query.mockResolvedValueOnce([[]])

    const response = await request('/readiness?site=JEPARA', {
      auth: auth({ sites: ['JEPARA'] }),
    })

    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).toContain('s.code IN (?)')
    expect(mocks.query.mock.calls[0]?.[1]).toEqual(['JEPARA', 'JEPARA'])
  })

  it('Director membaca readiness global tanpa pembatas site access', async () => {
    mocks.query.mockResolvedValueOnce([[]])

    const response = await request('/readiness', {
      auth: auth({ roles: ['DIRECTOR'], permissions: ['production.view'], sites: [] }),
    })

    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).not.toContain("s.code IN ('')")
    expect(mocks.query.mock.calls[0]?.[1]).toEqual([])
  })

  it('menolak assignment readiness tanpa production.view sebelum query database', async () => {
    const response = await request('/assignment-readiness', {
      auth: auth({ permissions: [] }),
    })

    expect(response.status).toBe(403)
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('memfilter assignment readiness berdasarkan site, masalah, dan pencarian', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            employeeUid: '33333333-3333-4333-8333-333333333333',
            employeeNumber: 'J3108-001',
            fullName: 'Ariel Peterpan',
            employeeType: 'BORONGAN',
            site: 'JEPARA',
            siteName: 'Site Jepara',
            productionSectionUid: '44444444-4444-4444-8444-444444444444',
            productionSectionCode: 'LINTING',
            productionSectionName: 'Linting',
            assignmentCount: 0,
            primaryAssignmentCount: 0,
            primaryJobUid: null,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            employeeType: 'BORONGAN',
            site: 'JEPARA',
            productionSectionUid: '44444444-4444-4444-8444-444444444444',
            productionSectionCode: 'LINTING',
            productionSectionName: 'Linting',
          },
        ],
      ])

    const response = await request(
      '/assignment-readiness?asOf=2026-08-21&site=JEPARA&employeeType=BORONGAN&productionSectionUid=44444444-4444-4444-8444-444444444444&query=Ariel&issue=UNASSIGNED&page=2&pageSize=25',
      { auth: auth({ sites: ['JEPARA'] }) }
    )

    expect(response.status).toBe(200)
    const countSql = String(mocks.query.mock.calls[0]?.[0])
    expect(countSql).toContain('assignmentCount=0')
    expect(countSql).toContain('active_history.employee_id=eh.employee_id')
    expect(countSql.match(/s\.code IN \(\?\)/g)).toHaveLength(2)
    expect(mocks.query.mock.calls[0]?.[1]).toEqual([
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      'JEPARA',
      'JEPARA',
      'BORONGAN',
      '44444444-4444-4444-8444-444444444444',
      '%Ariel%',
      '%Ariel%',
      '%Ariel%',
      '%Ariel%',
      '%Ariel%',
    ])
    const body = (await response.json()) as Record<string, unknown>
    expect(body).toMatchObject({
      total: 1,
      page: 2,
      pageSize: 25,
      asOf: '2026-08-21',
      issue: 'UNASSIGNED',
      facets: {
        employeeTypes: ['BORONGAN'],
        productionSections: [
          {
            uid: '44444444-4444-4444-8444-444444444444',
            code: 'LINTING',
            name: 'Linting',
            site: 'JEPARA',
          },
        ],
      },
      items: [
        {
          employee: {
            uid: '33333333-3333-4333-8333-333333333333',
            employeeNumber: 'J3108-001',
            fullName: 'Ariel Peterpan',
            employeeType: 'BORONGAN',
          },
          site: { code: 'JEPARA', name: 'Site Jepara' },
          productionSection: {
            uid: '44444444-4444-4444-8444-444444444444',
            code: 'LINTING',
            name: 'Linting',
          },
          assignmentCount: 0,
          primaryAssignmentCount: 0,
          currentPrimaryJob: null,
          issueCodes: ['UNASSIGNED', 'MISSING_PRIMARY'],
        },
      ],
    })
  })

  it('mengembalikan pekerjaan utama hanya ketika tepat satu assignment utama aktif', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            employeeUid: '33333333-3333-4333-8333-333333333333',
            employeeNumber: 'J3108-001',
            fullName: 'Ariel Peterpan',
            employeeType: 'TRAINING',
            site: 'JEPARA',
            siteName: 'Site Jepara',
            productionSectionUid: null,
            assignmentCount: 2,
            primaryAssignmentCount: 1,
            primaryJobUid: '11111111-1111-4111-8111-111111111111',
            primaryJobCode: 'BORONGAN-LINTING',
            primaryJobName: 'Linting',
          },
        ],
      ])
      .mockResolvedValueOnce([[]])

    const response = await request(
      '/assignment-readiness?asOf=2026-08-21&issue=READY',
      { auth: auth({ sites: ['JEPARA'] }) }
    )

    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).toContain(
      'assignmentCount>0 AND primaryAssignmentCount=1'
    )
    const body = (await response.json()) as {
      items: Array<Record<string, unknown>>
    }
    expect(body.items[0]).toMatchObject({
      productionSection: null,
      issueCodes: [],
      currentPrimaryJob: {
        uid: '11111111-1111-4111-8111-111111111111',
        code: 'BORONGAN-LINTING',
        name: 'Linting',
      },
    })
  })

  it('Director dapat membaca assignment readiness lintas site tanpa site access', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])

    const response = await request(
      '/assignment-readiness?asOf=2026-08-21&issue=ALL',
      {
        auth: auth({
          roles: ['DIRECTOR'],
          permissions: ['production.view'],
          sites: [],
        }),
      }
    )

    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).not.toContain('s.code IN')
    expect(mocks.query.mock.calls[0]?.[1]).toEqual([
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
      '2026-08-21',
    ])
  })

  it('menolak filter assignment readiness yang tidak dikenal', async () => {
    const response = await request(
      '/assignment-readiness?employeeType=BULANAN&productionSectionUid=bukan-uuid',
      { auth: auth({ sites: ['JEPARA'] }) }
    )

    expect(response.status).toBe(422)
    expect(mocks.query).not.toHaveBeenCalled()
  })

  it('detail assignment karyawan tetap dibatasi site access di SQL', async () => {
    mocks.query.mockResolvedValueOnce([[]])
    const employeeUid = '33333333-3333-4333-8333-333333333333'

    const response = await request(`/assignments/${employeeUid}`, {
      auth: auth({ permissions: ['production.view'], sites: ['KLATEN'] }),
    })

    expect(response.status).toBe(200)
    expect(String(mocks.query.mock.calls[0]?.[0])).toContain('s.code IN (?)')
    expect(mocks.query.mock.calls[0]?.[1]).toEqual([employeeUid, 'KLATEN'])
  })

  it('membuat pekerjaan utama berbeda per Bagian Produksi secara atomik', async () => {
    const firstEmployeeUid = '33333333-3333-4333-8333-333333333331'
    const secondEmployeeUid = '33333333-3333-4333-8333-333333333332'
    const lintingJobUid = '11111111-1111-4111-8111-111111111111'
    const packingJobUid = '22222222-2222-4222-8222-222222222222'
    mocks.query
      .mockResolvedValueOnce([
        [
          {
            jobId: 20,
            jobUid: lintingJobUid,
            jobCode: 'BORONGAN-LINTING',
            jobName: 'Linting',
            siteId: 1,
          },
          {
            jobId: 21,
            jobUid: packingJobUid,
            jobCode: 'BORONGAN-PACKING',
            jobName: 'Packing',
            siteId: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { jobId: 20, rateCount: 1 },
          { jobId: 21, rateCount: 1 },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { employeeId: 10, uid: firstEmployeeUid },
          { employeeId: 11, uid: secondEmployeeUid },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { employeeId: 10, startDate: todayJakarta() },
          { employeeId: 11, startDate: todayJakarta() },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { employeeId: 10, effectiveFrom: todayJakarta() },
          { employeeId: 11, effectiveFrom: todayJakarta() },
        ],
      ])
      .mockResolvedValueOnce([
        [
          { employeeId: 10, historyCount: 1 },
          { employeeId: 11, historyCount: 1 },
        ],
      ])
      .mockResolvedValueOnce([[]])

    const response = await request('/assignments/batch', {
      method: 'POST',
      auth: auth({
        permissions: ['production.manage_master'],
        sites: ['JEPARA'],
      }),
      body: {
        items: [
          { employeeUid: firstEmployeeUid, jobUid: lintingJobUid },
          { employeeUid: secondEmployeeUid, jobUid: packingJobUid },
        ],
        site: 'JEPARA',
        effectiveFrom: todayJakarta(),
      },
    })

    expect(response.status).toBe(201)
    await expect(response.json()).resolves.toMatchObject({ created: 2 })
    const assignmentInserts = mocks.execute.mock.calls.filter((call) =>
      String(call[0]).includes('INSERT INTO employee_job_assignments')
    )
    expect(assignmentInserts).toHaveLength(2)
    expect(assignmentInserts[0]?.[1]).toContain(20)
    expect(assignmentInserts[1]?.[1]).toContain(21)
    expect(mocks.audit).toHaveBeenCalledTimes(2)
    expect(mocks.commit).toHaveBeenCalledOnce()
    expect(mocks.rollback).not.toHaveBeenCalled()
  })

  it('menolak batch onboarding jika tarif aktif pekerjaan belum tersedia', async () => {
    const jobUid = '11111111-1111-4111-8111-111111111111'
    mocks.query
      .mockResolvedValueOnce([
        [
          {
            jobId: 20,
            jobUid,
            jobCode: 'BORONGAN-LINTING',
            jobName: 'Linting',
            siteId: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([[]])

    const response = await request('/assignments/batch', {
      method: 'POST',
      auth: auth({
        permissions: ['production.manage_master'],
        sites: ['JEPARA'],
      }),
      body: {
        items: [
          {
            employeeUid: '33333333-3333-4333-8333-333333333331',
            jobUid,
          },
        ],
        site: 'JEPARA',
        effectiveFrom: todayJakarta(),
      },
    })

    expect(response.status).toBe(422)
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.commit).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })

  it('menerima tanggal mulai onboarding yang sudah lewat', async () => {
    const employeeUid = '33333333-3333-4333-8333-333333333331'
    const jobUid = '11111111-1111-4111-8111-111111111111'
    mocks.query
      .mockResolvedValueOnce([[
        {
          jobId: 20,
          jobUid,
          jobCode: 'BORONGAN-LINTING',
          jobName: 'Linting',
          siteId: 1,
        },
      ]])
      .mockResolvedValueOnce([[{ jobId: 20, rateCount: 1 }]])
      .mockResolvedValueOnce([[{ employeeId: 10, uid: employeeUid }]])
      .mockResolvedValueOnce([
        [{ employeeId: 10, startDate: '2026-08-15' }],
      ])
      .mockResolvedValueOnce([
        [{ employeeId: 10, effectiveFrom: '2026-08-15' }],
      ])
      .mockResolvedValueOnce([[{ employeeId: 10, historyCount: 1 }]])
      .mockResolvedValueOnce([[]])

    const response = await request('/assignments/batch', {
      method: 'POST',
      auth: auth({
        permissions: ['production.manage_master'],
        sites: ['JEPARA'],
      }),
      body: {
        items: [{ employeeUid, jobUid }],
        site: 'JEPARA',
        effectiveFrom: '2026-08-15',
      },
    })

    expect(response.status).toBe(201)
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO employee_job_assignments'),
      expect.arrayContaining(['2026-08-15'])
    )
  })

  it('menolak tanggal mulai pekerjaan yang berbeda dari kontrak aktif', async () => {
    const employeeUid = '33333333-3333-4333-8333-333333333331'
    const jobUid = '11111111-1111-4111-8111-111111111111'
    mocks.query
      .mockResolvedValueOnce([
        [
          {
            jobId: 20,
            jobUid,
            jobCode: 'BORONGAN-LINTING',
            jobName: 'Linting',
            siteId: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([[{ jobId: 20, rateCount: 1 }]])
      .mockResolvedValueOnce([
        [{ employeeId: 10, uid: employeeUid, employeeNumber: 'PKDS-2607-17001' }],
      ])
      .mockResolvedValueOnce([
        [{ employeeId: 10, startDate: '2026-09-01' }],
      ])
      .mockResolvedValueOnce([
        [{ employeeId: 10, effectiveFrom: '2026-09-01' }],
      ])

    const response = await request('/assignments/batch', {
      method: 'POST',
      auth: auth({
        permissions: ['production.manage_master'],
        sites: ['JEPARA'],
      }),
      body: {
        items: [{ employeeUid, jobUid }],
        site: 'JEPARA',
        effectiveFrom: '2026-09-26',
      },
    })

    expect(response.status).toBe(422)
    await expect(response.json()).resolves.toMatchObject({
      message: expect.stringContaining('2026-09-01'),
    })
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.rollback).toHaveBeenCalledOnce()
  })

  it('memulai pekerjaan pascamutasi pada awal histori site baru', async () => {
    const employeeUid = '33333333-3333-4333-8333-333333333331'
    const jobUid = '11111111-1111-4111-8111-111111111111'
    mocks.query
      .mockResolvedValueOnce([
        [
          {
            jobId: 20,
            jobUid,
            jobCode: 'BORONGAN-LINTING',
            jobName: 'Linting',
            siteId: 1,
          },
        ],
      ])
      .mockResolvedValueOnce([[{ jobId: 20, rateCount: 1 }]])
      .mockResolvedValueOnce([
        [{ employeeId: 10, uid: employeeUid, employeeNumber: 'PSMG-2008-18002' }],
      ])
      .mockResolvedValueOnce([
        [{ employeeId: 10, startDate: '2026-08-18' }],
      ])
      .mockResolvedValueOnce([
        [{ employeeId: 10, effectiveFrom: '2026-09-19' }],
      ])
      .mockResolvedValueOnce([[{ employeeId: 10, historyCount: 1 }]])
      .mockResolvedValueOnce([[]])

    const response = await request('/assignments/batch', {
      method: 'POST',
      auth: auth({
        permissions: ['production.manage_master'],
        sites: ['JEPARA'],
      }),
      body: {
        items: [{ employeeUid, jobUid, effectiveFrom: '2026-09-19' }],
        site: 'JEPARA',
      },
    })

    expect(response.status).toBe(201)
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO employee_job_assignments'),
      expect.arrayContaining(['2026-09-19'])
    )
    expect(mocks.commit).toHaveBeenCalledOnce()
  })

  it('menolak tanggal mulai onboarding di masa depan', async () => {
    const response = await request('/assignments/batch', {
      method: 'POST',
      auth: auth({
        permissions: ['production.manage_master'],
        sites: ['JEPARA'],
      }),
      body: {
        items: [
          {
            employeeUid: '33333333-3333-4333-8333-333333333331',
            jobUid: '11111111-1111-4111-8111-111111111111',
          },
        ],
        site: 'JEPARA',
        effectiveFrom: '2099-01-01',
      },
    })

    expect(response.status).toBe(422)
    expect(mocks.query).not.toHaveBeenCalled()
    expect(mocks.execute).not.toHaveBeenCalled()
  })

  it.each(['PRODUCTION_ADMIN', 'SITE_SUPERVISOR', 'DIRECTOR', 'QC'])(
    'denies tariff reads and writes for %s regardless of granted permissions', async (role) => {
      for (const [path, method] of [['/rates', 'GET'], ['/RATES/', 'POST'],
        ['/rates/11111111-1111-4111-8111-111111111111/correction-preview', 'POST'],
        ['/rates/11111111-1111-4111-8111-111111111111/activate', 'POST']]) {
        const response = await request(path, {
          method,
          auth: auth({ roles: [role], permissions: ['production.view', 'production.manage_master'] }),
        })
        expect(response.status).toBe(403)
      }
      expect(mocks.query).not.toHaveBeenCalled()
      expect(mocks.execute).not.toHaveBeenCalled()
    }
  )

  it('tarif baru selalu dibuat sebagai Draft walau user punya izin master', async () => {
    mocks.query.mockResolvedValueOnce([
      [{ siteId: 1, jobId: 2, defaultUnitId: 3, unitId: 3 }],
    ])

    const response = await request('/rates', {
      method: 'POST',
      auth: auth({ roles: ['HR_OFFICER'], permissions: ['production.manage_master'], sites: ['JEPARA'] }),
      body: {
        site: 'JEPARA',
        jobUid: '11111111-1111-4111-8111-111111111111',
        unitUid: '22222222-2222-4222-8222-222222222222',
        effectiveFrom: '2026-08-01',
        rateAmount: '1200',
        tiers: [
          { minQuantity: '1', rateAmount: '1200' },
          { minQuantity: '501', rateAmount: '1600' },
        ],
      },
    })

    expect(response.status).toBe(201)
    const insertCall = mocks.execute.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO production_job_rates')
    )
    expect(insertCall?.[1]).toContain('DRAFT')
    const tierCalls = mocks.execute.mock.calls.filter((call) =>
      String(call[0]).includes('INSERT INTO production_job_rate_tiers')
    )
    expect(tierCalls).toHaveLength(2)
    expect(tierCalls[1]?.[1]).toEqual([expect.any(String), 1, '501', '1600.0000', expect.any(Number), expect.any(Number)])
    expect(mocks.commit).toHaveBeenCalledOnce()
  })

  it('menolak ambang tarif yang tidak berurutan sebelum mengubah database', async () => {
    const response = await request('/rates', {
      method: 'POST',
      auth: auth({ roles: ['HR_OFFICER'], permissions: ['production.manage_master'], sites: ['JEPARA'] }),
      body: {
        site: 'JEPARA',
        jobUid: '11111111-1111-4111-8111-111111111111',
        unitUid: '22222222-2222-4222-8222-222222222222',
        effectiveFrom: '2026-08-01',
        rateAmount: '1200',
        tiers: [
          { minQuantity: '1', rateAmount: '1200' },
          { minQuantity: '501', rateAmount: '1600' },
          { minQuantity: '500', rateAmount: '1700' },
        ],
      },
    })
    expect(response.status).toBe(422)
    expect(mocks.query).not.toHaveBeenCalled()
    expect(mocks.execute).not.toHaveBeenCalled()
  })

  it('penugasan terbuka wajib berada pada histori Borongan/Training yang juga terbuka', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ employeeId: 10, jobId: 20, siteId: 1 }]])
      .mockResolvedValueOnce([[{ id: 30 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])

    const response = await request('/assignments', {
      method: 'POST',
      auth: auth({ permissions: ['production.manage_master'], sites: ['JEPARA'] }),
      body: {
        employeeUid: '33333333-3333-4333-8333-333333333333',
        jobUid: '11111111-1111-4111-8111-111111111111',
        site: 'JEPARA',
        effectiveFrom: '2026-08-01',
        effectiveTo: null,
        isPrimary: true,
        reason: 'Penugasan awal pekerjaan Produksi.',
      },
    })

    expect(response.status).toBe(201)
    const historyCall = mocks.query.mock.calls.find((call) =>
      String(call[0]).includes('FROM employee_employment_histories')
    )
    expect(String(historyCall?.[0])).toContain("et.code IN ('BORONGAN','TRAINING')")
    expect(String(historyCall?.[0])).toContain('eh.effective_to IS NULL')
    expect(historyCall?.[1]).toEqual([10, 1, '2026-08-01', '2026-08-01', null, null, null])
  })
})
