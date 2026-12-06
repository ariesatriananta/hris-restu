import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import type { RowDataPacket, ResultSetHeader } from 'mysql2'
import { z } from 'zod'
import { pool } from '../db.js'
import { ApiError } from '../lib/errors.js'
import { writeAudit } from '../lib/audit.js'
import { assertAssistanceDatesUnused, assertNoSiteAssistance } from '../lib/employee-site-assistance.js'
import { requirePermission, type AuthContext } from '../middleware/authenticate.js'

export const employeeSiteAssistancesRouter = Router()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v, 'Tanggal tidak valid.')
const input = z.object({ employeeUids: z.array(z.string().uuid()).min(1).max(100), hostSiteUid: z.string().uuid(), shiftUid: z.string().uuid(), productionModuleSectionUid: z.string().uuid(), productionJobUid: z.string().uuid(), effectiveFrom: day, effectiveTo: day.nullish(), workDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(), trainingDailyRate: z.number().positive().max(999999999).optional(), notes: z.string().trim().max(500).optional() }).strict().refine(v => !v.effectiveTo || v.effectiveTo >= v.effectiveFrom, 'Tanggal selesai sebelum mulai.').refine(v => new Set(v.employeeUids).size === v.employeeUids.length, 'Karyawan dipilih berulang.')
function allowed(auth: AuthContext, site: string) { if (!auth.roles.includes('SUPER_ADMIN') && !auth.siteAccess.includes(site)) throw new ApiError(403, 'Akses site asal dan tujuan diperlukan.') }

employeeSiteAssistancesRouter.get('/site-assistances/context', requirePermission('employees.manage'), async (_req, res, next) => {
  try {
    const auth = res.locals.auth as AuthContext
    const [sites] = await pool.query<RowDataPacket[]>('SELECT uid,code,name FROM sites WHERE is_active=1 ORDER BY name')
    const [shifts] = await pool.query<RowDataPacket[]>('SELECT sh.uid,s.uid hostSiteUid,sh.code,sh.name FROM shifts sh JOIN sites s ON s.id=sh.site_id WHERE sh.is_active=1 AND s.is_active=1 ORDER BY sh.name')
    const [moduleSections] = await pool.query<RowDataPacket[]>('SELECT ms.uid,s.uid hostSiteUid,m.uid moduleUid,m.name moduleName,sec.name sectionName FROM production_module_sections ms JOIN production_modules m ON m.id=ms.production_module_id JOIN sites s ON s.id=m.site_id JOIN production_sections sec ON sec.id=ms.production_section_id WHERE ms.is_active=1 AND m.is_active=1 AND sec.is_active=1 ORDER BY m.name,sec.name')
    const [jobs] = await pool.query<RowDataPacket[]>('SELECT uid,code,name FROM production_jobs WHERE is_active=1 ORDER BY name')
    const visible = sites.filter(s => auth.roles.includes('SUPER_ADMIN') || auth.siteAccess.includes(String(s.code)))
    const siteUids = new Set(visible.map(s => s.uid))
    res.json({ sites: visible, shifts: shifts.filter(s => siteUids.has(s.hostSiteUid)), moduleSections: moduleSections.filter(s => siteUids.has(s.hostSiteUid)), jobs })
  } catch (error) { next(error) }
})

employeeSiteAssistancesRouter.get('/site-assistances', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const auth = res.locals.auth as AuthContext
    const employeeUid = z.string().uuid().optional().parse(req.query.employeeUid)
    const limit = z.coerce.number().int().min(1).max(500).default(50).parse(req.query.limit)
    const [items] = await pool.query<RowDataPacket[]>(`SELECT a.uid,e.uid employeeUid,e.employee_number employeeNumber,e.full_name fullName,
      hs.code homeSite,ts.code hostSite,ts.uid hostSiteUid,sh.uid shiftUid,sh.name shiftName,
      ms.uid productionModuleSectionUid,m.name moduleName,sec.name sectionName,j.uid productionJobUid,j.name jobName,
      DATE_FORMAT(a.effective_from,'%Y-%m-%d') effectiveFrom,DATE_FORMAT(a.effective_to,'%Y-%m-%d') effectiveTo,a.status,a.notes,a.training_daily_rate trainingDailyRate
      FROM employee_site_assistances a JOIN employees e ON e.id=a.employee_id JOIN sites hs ON hs.id=a.home_site_id JOIN sites ts ON ts.id=a.host_site_id
      JOIN shifts sh ON sh.id=a.shift_id JOIN production_module_sections ms ON ms.id=a.production_module_section_id
      JOIN production_modules m ON m.id=ms.production_module_id JOIN production_sections sec ON sec.id=ms.production_section_id JOIN production_jobs j ON j.id=a.production_job_id
      WHERE (? IS NULL OR e.uid=?) ORDER BY a.created_at DESC,a.id DESC LIMIT ?`, [employeeUid ?? null, employeeUid ?? null, limit])
    res.setHeader('Cache-Control', 'no-store')
    res.json({ items: items.filter(r => auth.roles.includes('SUPER_ADMIN') || (auth.siteAccess.includes(String(r.homeSite)) && auth.siteAccess.includes(String(r.hostSite)))) })
  } catch (error) { next(error) }
})

employeeSiteAssistancesRouter.post('/site-assistances', requirePermission('employees.manage'), async (req, res, next) => {
  const conn = await pool.getConnection()
  try {
    const data = input.parse(req.body)
    const auth = res.locals.auth as AuthContext
    await conn.beginTransaction()
    const [targets] = await conn.query<RowDataPacket[]>(`SELECT s.id siteId,s.code,sh.id shiftId,ms.id moduleSectionId,j.id jobId
      FROM sites s JOIN shifts sh ON sh.site_id=s.id AND sh.uid=? AND sh.is_active=1
      JOIN production_modules m ON m.site_id=s.id AND m.is_active=1
      JOIN production_module_sections ms ON ms.production_module_id=m.id AND ms.uid=? AND ms.is_active=1
      JOIN production_sections sec ON sec.id=ms.production_section_id AND sec.is_active=1
      JOIN production_jobs j ON j.uid=? AND j.is_active=1 WHERE s.uid=? AND s.is_active=1`, [data.shiftUid, data.productionModuleSectionUid, data.productionJobUid, data.hostSiteUid])
    const target = targets[0]
    if (!target) throw new ApiError(422, 'Shift, bagian, atau pekerjaan tujuan tidak valid.')
    allowed(auth, String(target.code))
    const [rates] = await conn.query<RowDataPacket[]>(`SELECT id FROM production_job_rates WHERE site_id=? AND production_job_id=? AND status='ACTIVE'
      AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) FOR UPDATE`, [target.siteId, target.jobId, data.effectiveFrom, data.effectiveFrom])
    if (rates.length !== 1) throw new ApiError(422, 'Pekerjaan tujuan harus memiliki satu tarif aktif pada tanggal mulai.')
    const items = []
    for (const uid of [...data.employeeUids].sort()) {
      const [employees] = await conn.query<RowDataPacket[]>('SELECT e.id,e.current_site_id homeSiteId,s.code homeSite FROM employees e JOIN sites s ON s.id=e.current_site_id WHERE e.uid=? FOR UPDATE', [uid])
      const employee = employees[0]
      if (!employee) throw new ApiError(404, 'Karyawan tidak ditemukan.')
      allowed(auth, String(employee.homeSite))
      if (Number(employee.homeSiteId) === Number(target.siteId)) throw new ApiError(422, 'Site tujuan harus berbeda dari site asal.')
      const [histories] = await conn.query<RowDataPacket[]>(`SELECT h.id,t.code employeeType FROM employee_employment_histories h JOIN employee_types t ON t.id=h.employee_type_id
        JOIN employee_statuses st ON st.id=h.employee_status_id WHERE h.employee_id=? AND h.status='ACTIVE'
        AND h.site_id=? AND t.code IN ('BORONGAN','TRAINING') AND st.allows_attendance=1 AND st.allows_production=1
        AND h.effective_from<=? AND (h.effective_to IS NULL OR h.effective_to>=COALESCE(?,'9999-12-31')) FOR UPDATE`, [employee.id, employee.homeSiteId, data.effectiveFrom, data.effectiveTo ?? null])
      if (histories.length !== 1) throw new ApiError(409, 'Perbantuan memerlukan satu penempatan aktif Borongan/Training yang mencakup seluruh jadwal.')
      // Count every overlapping active segment, including a partial segment with another type/status/site.
      const [overlappingHistories] = await conn.query<RowDataPacket[]>(`SELECT id FROM employee_employment_histories
        WHERE employee_id=? AND status='ACTIVE' AND effective_from<=COALESCE(?,'9999-12-31')
          AND (effective_to IS NULL OR effective_to>=?) FOR UPDATE`, [employee.id, data.effectiveTo ?? null, data.effectiveFrom])
      if (overlappingHistories.length !== 1) throw new ApiError(409, 'Histori penempatan bertumpang tindih pada jadwal perbantuan. Periksa histori karyawan.')
      if (histories[0].employeeType === 'TRAINING' && !data.trainingDailyRate) throw new ApiError(422, 'Isi upah harian Training selama perbantuan.')
      const [scheduled] = await conn.query<RowDataPacket[]>(`SELECT id FROM scheduled_employee_mutations WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') AND effective_from<=COALESCE(?,'9999-12-31') UNION ALL SELECT id FROM scheduled_employee_status_changes WHERE employee_id=? AND status IN ('SCHEDULED','FAILED') AND effective_date<=COALESCE(?,'9999-12-31') LIMIT 1`, [employee.id, data.effectiveTo ?? null, employee.id, data.effectiveTo ?? null])
      if (scheduled.length) throw new ApiError(409, 'Selesaikan jadwal mutasi/status karyawan sebelum membuat perbantuan.')
      await assertNoSiteAssistance(conn, Number(employee.id), data.effectiveFrom, data.effectiveTo)
      await assertAssistanceDatesUnused(conn, Number(employee.id), data.effectiveFrom, data.effectiveTo ?? null, Number(target.siteId))
      const assistanceUid = randomUUID()
      const [created] = await conn.execute<ResultSetHeader>(`INSERT INTO employee_site_assistances(uid,employee_id,home_site_id,host_site_id,shift_id,production_module_section_id,production_job_id,effective_from,effective_to,work_days_json,training_daily_rate,notes,created_by,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [assistanceUid, employee.id, employee.homeSiteId, target.siteId, target.shiftId, target.moduleSectionId, target.jobId, data.effectiveFrom, data.effectiveTo ?? null, JSON.stringify(data.workDays ?? [1,2,3,4,5]), histories[0].employeeType === 'TRAINING' ? data.trainingDailyRate : null, data.notes ?? null, auth.id, auth.id])
      await writeAudit({ auth, request: req, action: 'CREATE', table: 'employee_site_assistances', recordId: created.insertId, recordUid: assistanceUid, siteId: Number(target.siteId), description: 'Menjadwalkan perbantuan antar-site.', afterData: { effectiveFrom: data.effectiveFrom, effectiveTo: data.effectiveTo ?? null, hostSite: target.code } }, conn)
      items.push({ uid: assistanceUid, employeeUid: uid })
    }
    await conn.commit()
    res.status(201).json({ items })
  } catch (error) { await conn.rollback(); next(error) } finally { conn.release() }
})

for (const action of ['end', 'cancel'] as const) {
  employeeSiteAssistancesRouter[action === 'end' ? 'patch' : 'post'](`/site-assistances/:uid/${action}`, requirePermission('employees.manage'), async (req, res, next) => {
    const conn = await pool.getConnection()
    try {
      const uid = z.string().uuid().parse(req.params.uid)
      const auth = res.locals.auth as AuthContext
      const data = action === 'end' ? z.object({ effectiveTo: day }).strict().parse(req.body) : null
      await conn.beginTransaction()
      // Match operational writers' lock order: employee first, assistance second.
      const [locks] = await conn.query<RowDataPacket[]>('SELECT e.id FROM employees e JOIN employee_site_assistances a ON a.employee_id=e.id WHERE a.uid=? FOR UPDATE', [uid])
      if (!locks.length) throw new ApiError(404, 'Perbantuan tidak ditemukan.')
      const [rows] = await conn.query<RowDataPacket[]>(`SELECT a.*,DATE_FORMAT(a.effective_from,'%Y-%m-%d') startDate,DATE_FORMAT(a.effective_to,'%Y-%m-%d') endDate,hs.code homeSite,ts.code hostSite FROM employee_site_assistances a JOIN sites hs ON hs.id=a.home_site_id JOIN sites ts ON ts.id=a.host_site_id WHERE a.uid=? FOR UPDATE`, [uid])
      const row = rows[0]
      allowed(auth, String(row.homeSite)); allowed(auth, String(row.hostSite))
      if (row.status !== 'ACTIVE') throw new ApiError(409, 'Perbantuan sudah dibatalkan.')
      if (data) {
        if (data.effectiveTo < row.startDate) throw new ApiError(422, 'Tanggal selesai sebelum mulai.')
        if (row.endDate && data.effectiveTo > row.endDate) throw new ApiError(422, 'Buat penugasan baru untuk perpanjangan.')
        if (data.effectiveTo === row.endDate) { await conn.commit(); res.json({ uid }); return }
        const [nextDays] = await conn.query<RowDataPacket[]>("SELECT DATE_FORMAT(DATE_ADD(?,INTERVAL 1 DAY),'%Y-%m-%d') nextDate", [data.effectiveTo])
        await assertAssistanceDatesUnused(conn, Number(row.employee_id), String(nextDays[0].nextDate), row.endDate ?? null, Number(row.host_site_id))
        await conn.execute('UPDATE employee_site_assistances SET effective_to=?,updated_by=? WHERE id=?', [data.effectiveTo, auth.id, row.id])
      } else {
        await assertAssistanceDatesUnused(conn, Number(row.employee_id), String(row.startDate), row.endDate ?? null, Number(row.host_site_id))
        await conn.execute("UPDATE employee_site_assistances SET status='CANCELLED',cancelled_at=UTC_TIMESTAMP(3),cancelled_by=?,updated_by=? WHERE id=?", [auth.id, auth.id, row.id])
      }
      await writeAudit({ auth, request: req, action: 'UPDATE', table: 'employee_site_assistances', recordId: Number(row.id), recordUid: uid, siteId: Number(row.host_site_id), description: data ? 'Mengakhiri perbantuan antar-site.' : 'Membatalkan perbantuan antar-site.', afterData: data ?? { status: 'CANCELLED' } }, conn)
      await conn.commit(); res.json({ uid })
    } catch (error) { await conn.rollback(); next(error) } finally { conn.release() }
  })
}
