import { Router } from 'express'
import type { RowDataPacket } from 'mysql2'
import { z } from 'zod'
import { pool } from '../db.js'
import { env } from '../config.js'
import { ApiError } from '../lib/errors.js'
import { googleDriveDocument } from '../lib/google-drive-document.js'
import { requirePermission, type AuthContext } from '../middleware/authenticate.js'

export const employeeLegacyCopyRouter = Router()
const input = z.object({ employeeUids: z.array(z.string().uuid().toLowerCase()).min(1).max(500) }).strict()
  .refine(({ employeeUids }) => new Set(employeeUids).size === employeeUids.length, 'Karyawan tidak boleh dipilih berulang.')

employeeLegacyCopyRouter.post('/legacy-copy', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const { employeeUids } = input.parse(req.body)
    const auth = res.locals.auth as AuthContext
    const allSites = auth.roles.includes('SUPER_ADMIN')
    if (!allSites && !auth.siteAccess.length) throw new ApiError(403, 'Akses site ditolak.')
    const scope = allSites ? '' : `AND s.code IN (${auth.siteAccess.map(() => '?').join(',')})`
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT e.uid,e.full_name fullName,e.gender,e.national_id_number nationalIdNumber,
        e.family_card_number familyCardNumber,e.birth_place birthPlace,DATE_FORMAT(e.birth_date,'%Y-%m-%d') birthDate,
        e.phone,e.address,e.rtrw,e.kelurahan,e.kecamatan,e.city,e.education_level educationLevel,
        ktp.external_url ktpExternalUrl,kf.storage_path ktpPath,kk.external_url kkExternalUrl,ff.storage_path kkPath
       FROM employees e JOIN sites s ON s.id=e.current_site_id
       LEFT JOIN employee_documents ktp ON ktp.id=(SELECT d.id FROM employee_documents d
         WHERE d.employee_id=e.id AND d.document_type='KTP' AND d.status='ACTIVE' ORDER BY d.created_at DESC,d.id DESC LIMIT 1)
       LEFT JOIN files kf ON kf.id=ktp.file_id
       LEFT JOIN employee_documents kk ON kk.id=(SELECT d.id FROM employee_documents d
         WHERE d.employee_id=e.id AND d.document_type='KK' AND d.status='ACTIVE' ORDER BY d.created_at DESC,d.id DESC LIMIT 1)
       LEFT JOIN files ff ON ff.id=kk.file_id
       WHERE e.uid IN (${employeeUids.map(() => '?').join(',')}) ${scope}`,
      [...employeeUids, ...(allSites ? [] : auth.siteAccess)])
    if (rows.length !== employeeUids.length)
      throw new ApiError(403, 'Sebagian karyawan tidak tersedia atau tidak dapat diakses. Muat ulang pilihan karyawan.')
    const byUid = new Map(rows.map((row) => [String(row.uid).toLowerCase(), row]))
    res.setHeader('Cache-Control', 'no-store')
    res.json({ items: employeeUids.map((uid) => {
      const { ktpExternalUrl, ktpPath, kkExternalUrl, kkPath, ...employee } = byUid.get(uid)!
      const documentUrl = (external?: string, path?: string) => external
        ? googleDriveDocument(external)?.url ?? ''
        : path ? `${env.R2_PUBLIC_BASE_URL.replace(/\/$/, '')}/${path}` : ''
      return { ...employee, ktpUrl: documentUrl(ktpExternalUrl, ktpPath), kkUrl: documentUrl(kkExternalUrl, kkPath) }
    }) })
  } catch (error) { next(error) }
})
