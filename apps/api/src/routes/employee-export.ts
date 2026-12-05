import { pocokanFilter } from '../lib/employee-pocokan.js'
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2'
import { z } from 'zod'
import { pool } from '../db.js'
import { env } from '../config.js'
import { ApiError } from '../lib/errors.js'
import { buildEmployeeWorkbook, EMPLOYEE_EXPORT_MAX_ROWS } from '../lib/employee-export.js'
import { googleDriveDocument } from '../lib/google-drive-document.js'
import { requirePermission, type AuthContext } from '../middleware/authenticate.js'

const filterInput = z.object({
  isPocokan: z.string().optional(),
  query: z.string().max(200).optional(), site: z.string().max(200).optional(), employeeType: z.string().max(200).optional(),
  employeeStatus: z.string().max(200).optional(), productionModule: z.string().max(20_000).optional(), productionSection: z.string().max(20_000).optional(),
})
export const employeeExportRouter = Router()
employeeExportRouter.get('/export.xlsx', requirePermission('employees.view'), async (req, res, next) => {
  try {
    const input = filterInput.parse(req.query)
    const auth = res.locals.auth as AuthContext
    const where = ['1=1']; const parameters: unknown[] = []
    if (!auth.roles.includes('SUPER_ADMIN')) {
      if (!auth.siteAccess.length) throw new ApiError(403, 'Akses site ditolak.')
      where.push(`s.code IN (${auth.siteAccess.map(() => '?').join(',')})`); parameters.push(...auth.siteAccess)
    }
    if (input.query) {
      where.push('(e.full_name LIKE ? OR e.employee_number LIKE ? OR e.barcode LIKE ?)')
      parameters.push(...Array(3).fill(`%${input.query}%`))
    }
    for (const [key, column] of Object.entries({ site: 's.code', employeeType: 'et.code', employeeStatus: 'es.code', productionModule: 'pm.uid', productionSection: 'ps.uid' })) {
      const values = input[key as keyof typeof input]?.split(',').filter(Boolean)
      if (values?.length) { where.push(`${column} IN (${values.map(() => '?').join(',')})`); parameters.push(...values) }
    }
    const pocokan = pocokanFilter.parse(input.isPocokan)
    if (pocokan.length === 1) { where.push('e.is_pocokan=?'); parameters.push(pocokan[0] === 'true' ? 1 : 0) }
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT e.employee_number employeeNumber,e.barcode,e.full_name fullName,e.nickname,e.is_pocokan isPocokan,e.origin_factory originFactory,e.gender,
        e.national_id_number nationalIdNumber,e.family_card_number familyCardNumber,e.birth_place birthPlace,
        DATE_FORMAT(e.birth_date,'%Y-%m-%d') birthDate,e.marital_status maritalStatus,e.religion,e.education_level educationLevel,
        e.address,e.rtrw,e.kelurahan,e.kecamatan,e.city,e.province,e.postal_code postalCode,e.phone,e.email,
        e.emergency_contact_name emergencyContactName,e.emergency_contact_phone emergencyContactPhone,e.emergency_contact_relation emergencyContactRelation,
        s.code site,d.name department,p.name position,w.name workGroup,pm.name productionModule,ps.name productionSection,
        et.code employeeType,es.code employeeStatus,DATE_FORMAT(e.join_date,'%Y-%m-%d') joinDate,
        DATE_FORMAT(e.join_date_training,'%Y-%m-%d') joinDateTraining,DATE_FORMAT(e.join_date_borong,'%Y-%m-%d') joinDateBorong,
        DATE_FORMAT(e.permanent_date,'%Y-%m-%d') permanentDate,DATE_FORMAT(e.resign_date,'%Y-%m-%d') resignDate,e.resign_reason resignReason,
        e.bpjs_health_number bpjsHealthNumber,e.bpjs_employment_number bpjsEmploymentNumber,
        e.bank_name bankName,e.bank_account_number bankAccountNumber,e.bank_account_name bankAccountName,e.tax_number taxNumber,e.notes,
        c.contract_number contractNumber,ct.code contractType,c.status contractStatus,
        DATE_FORMAT(c.start_date,'%Y-%m-%d') contractStartDate,DATE_FORMAT(c.end_date,'%Y-%m-%d') contractEndDate,
        DATE_FORMAT(c.signed_date,'%Y-%m-%d') contractSignedDate,DATE_FORMAT(c.terminated_at,'%Y-%m-%d') terminatedAt,c.termination_reason terminationReason,
        photo.storage_path photoPath,k.external_url ktpExternalUrl,kf.storage_path ktpPath,kk.external_url kkExternalUrl,kkf.storage_path kkPath
       FROM employees e JOIN sites s ON s.id=e.current_site_id JOIN employee_types et ON et.id=e.employee_type_id
       JOIN employee_statuses es ON es.id=e.employee_status_id
       LEFT JOIN departments d ON d.id=e.current_department_id LEFT JOIN positions p ON p.id=e.current_position_id
       LEFT JOIN work_groups w ON w.id=e.current_work_group_id
       LEFT JOIN production_module_sections pms ON pms.id=e.current_production_module_section_id
       LEFT JOIN production_modules pm ON pm.id=pms.production_module_id LEFT JOIN production_sections ps ON ps.id=pms.production_section_id
       LEFT JOIN employee_contracts c ON c.id=(SELECT ec.id FROM employee_contracts ec WHERE ec.employee_id=e.id AND ec.status<>'CANCELLED' ORDER BY ec.start_date DESC,ec.id DESC LIMIT 1)
       LEFT JOIN contract_types ct ON ct.id=c.contract_type_id LEFT JOIN files photo ON photo.id=e.photo_file_id
       LEFT JOIN employee_documents k ON k.id=(SELECT ed.id FROM employee_documents ed WHERE ed.employee_id=e.id AND ed.document_type='KTP' AND ed.status='ACTIVE' ORDER BY ed.created_at DESC,ed.id DESC LIMIT 1)
       LEFT JOIN files kf ON kf.id=k.file_id
       LEFT JOIN employee_documents kk ON kk.id=(SELECT ed.id FROM employee_documents ed WHERE ed.employee_id=e.id AND ed.document_type='KK' AND ed.status='ACTIVE' ORDER BY ed.created_at DESC,ed.id DESC LIMIT 1)
       LEFT JOIN files kkf ON kkf.id=kk.file_id
       WHERE ${where.join(' AND ')} ORDER BY e.created_at DESC,e.id DESC LIMIT ?`,
      [...parameters, EMPLOYEE_EXPORT_MAX_ROWS + 1])
    if (rows.length > EMPLOYEE_EXPORT_MAX_ROWS) throw new ApiError(422, 'Export maksimal 20.000 karyawan. Persempit filter lalu export kembali; data tidak dipotong.')
    const fileUrl = (path: unknown) => path ? `${env.R2_PUBLIC_BASE_URL.replace(/\/$/, '')}/${path}` : ''
    const documentUrl = (external: unknown, path: unknown) => external ? googleDriveDocument(String(external))?.url ?? '' : fileUrl(path)
    const workbook = buildEmployeeWorkbook(rows.map(({ photoPath, ktpPath, ktpExternalUrl, kkPath, kkExternalUrl, ...employee }) => ({
      ...employee, photoUrl: fileUrl(photoPath), ktpUrl: documentUrl(ktpExternalUrl, ktpPath), kkUrl: documentUrl(kkExternalUrl, kkPath),
    })), input, auth.name)
    const timestamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="master-karyawan-${timestamp}.xlsx"`)
    res.setHeader('Cache-Control', 'no-store')
    await workbook.xlsx.write(res)
    res.end()
  } catch (error) { next(error) }
})
