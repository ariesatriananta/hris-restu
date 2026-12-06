import { useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, UserRoundPlus } from 'lucide-react'
import { toast } from 'sonner'
import { safeInternalReturnTo } from '@/lib/list-return-to'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Main } from '@/components/layout/main'
import { uploadEmployeeFile } from '../data/files'
import {
  useEmployee,
  useRehireEmployee,
  useSaveDocument,
  useSaveEmployee,
} from '../data/queries'
import type { Employee } from '../domain'
import { employeeRehireDefaults } from '../rehire'
import { EmployeeForm } from './employee-form'
import {
  saveEmployeeRegistration,
  type EmployeeSaveProgress,
} from './employee-registration-save'

export function EmployeeRehirePage({
  sourceUid,
  returnTo,
}: {
  sourceUid: string
  returnTo?: string
}) {
  const source = useEmployee(sourceUid)
  const rehire = useRehireEmployee()
  const save = useSaveEmployee()
  const saveDocument = useSaveDocument()
  const navigate = useNavigate()
  const progress = useRef<EmployeeSaveProgress>({ documents: {} })
  const submitting = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [savedUid, setSavedUid] = useState<string>()
  const [savedEmployee, setSavedEmployee] = useState<Employee>()
  const [partialFailure, setPartialFailure] = useState(false)
  const listReturnTo = safeInternalReturnTo(returnTo, '/karyawan/data-karyawan')

  if (source.isPending) return <Main>Memuat data karyawan...</Main>
  if (!source.data || source.isError)
    return <Main>Data karyawan gagal dimuat.</Main>
  const employee = source.data
  const blocked =
    employee.employeeStatus !== 'RESIGNED' ||
    !employee.resignDate ||
    Boolean(employee.nextEmployeeUid)

  return (
    <Main className='max-w-5xl'>
      <Button asChild variant='ghost' className='mb-3 -ml-3'>
        <Link
          to='/karyawan/data-karyawan/$employeeUid'
          params={{ employeeUid: savedUid ?? sourceUid }}
          search={{ returnTo: listReturnTo }}
        >
          <ArrowLeft /> Detail karyawan
        </Link>
      </Button>
      <h1 className='mb-3 flex items-center gap-2 text-2xl font-bold'>
        <UserRoundPlus /> Daftarkan Masuk Kembali
      </h1>
      <p className='mb-5 text-muted-foreground'>
        {employee.fullName} · ID sebelumnya {employee.employeeNumber}
      </p>
      {blocked && !savedUid ? (
        <p role='alert'>
          {employee.nextEmployeeUid ? (
            <Link
              to='/karyawan/data-karyawan/$employeeUid'
              params={{ employeeUid: employee.nextEmployeeUid }}
              search={{ returnTo: listReturnTo }}
              className='text-primary underline'
            >
              Sudah didaftarkan masuk kembali: {employee.nextEmployeeNumber}.
              Buka data karyawan baru.
            </Link>
          ) : (
            'Masuk kembali hanya untuk karyawan Resign dengan tanggal resign yang sudah tercatat.'
          )}
        </p>
      ) : (
        <>
          <div className='mb-5 rounded-lg border border-primary/30 bg-primary/5 p-4'>
            <p className='font-medium'>
              Pendaftaran ini membuat ID karyawan baru.
            </p>
            <p className='mt-1 text-sm text-muted-foreground'>
              Data lama tetap Resign dan seluruh histori tetap tersimpan.
              Periksa identitas, pilih penempatan, dan isi tanggal masuk setelah
              tanggal resign sebelumnya. Kontrak, shift, dan pekerjaan produksi
              disiapkan ulang setelah pendaftaran.
            </p>
            {!savedUid && (
              <label className='mt-3 grid gap-1 text-sm'>
                <span>
                  Konfirmasi dengan mengetik ID lama:{' '}
                  <strong>{employee.employeeNumber}</strong>
                </span>
                <Input
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  autoComplete='off'
                  disabled={isSaving}
                />
              </label>
            )}
          </div>
          {partialFailure && (
            <p
              role='alert'
              className='mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm'
            >
              ID baru sudah dibuat. Simpan kembali untuk melanjutkan penyimpanan
              dokumen pada ID yang sama.
            </p>
          )}
          <EmployeeForm
            createDefaults={employeeRehireDefaults(employee)}
            employee={savedEmployee}
            isPending={isSaving}
            submitLabel={
              savedUid ? 'Lanjutkan penyimpanan' : 'Daftarkan dengan ID baru'
            }
            onCancel={() =>
              navigate({
                to: '/karyawan/data-karyawan/$employeeUid',
                params: { employeeUid: savedUid ?? sourceUid },
                search: { returnTo: listReturnTo },
              })
            }
            onSubmit={async (input, files) => {
              if (submitting.current) return
              if (
                !progress.current.employeeUid &&
                confirmation.trim() !== employee.employeeNumber
              ) {
                const message =
                  'Ketik ID karyawan lama dengan tepat untuk mengonfirmasi pendaftaran baru.'
                toast.error(message)
                throw new Error(message)
              }
              submitting.current = true
              setIsSaving(true)
              setPartialFailure(false)
              try {
                const result = await saveEmployeeRegistration({
                  input,
                  files,
                  progress: progress.current,
                  documents: {},
                  upload: uploadEmployeeFile,
                  saveDocument: saveDocument.mutateAsync,
                  onPersisted: setSavedUid,
                  saveEmployee: async (value) => {
                    const saved = value.uid
                      ? await save.mutateAsync(value)
                      : await rehire.mutateAsync({
                          sourceUid,
                          input: value.input,
                          confirmation: confirmation.trim(),
                          onPersisted: value.onPersisted,
                        })
                    setSavedEmployee(saved)
                    return saved
                  },
                })
                toast.success(
                  `Masuk kembali terdaftar dengan ID baru ${result.employeeNumber}. Lanjutkan kontrak dan penugasan.`
                )
                await navigate({
                  to: '/karyawan/data-karyawan/$employeeUid',
                  params: { employeeUid: result.uid },
                  search: { returnTo: listReturnTo },
                  ignoreBlocker: true,
                })
              } catch (error) {
                setPartialFailure(Boolean(progress.current.employeeUid))
                throw error
              } finally {
                submitting.current = false
                setIsSaving(false)
              }
            }}
          />
        </>
      )}
    </Main>
  )
}
