import '@/styles/index.css'
import { QRCodeSVG } from 'qrcode.react'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import type { Employee, EmployeeIdCardItem } from '../domain'
import {
  EmployeeIdCard,
  EmployeeIdCardBackFace,
  EmployeeIdCardFace,
} from './id-card'
import { IdCardPrintSheet } from './id-card-print-sheet'

const employee: Employee = {
  uid: 'emp-card-test',
  employeeNumber: 'RST-TEST-01',
  barcode: 'RSTTEST01',
  fullName: 'Karyawan Fiktif',
  employeeType: 'BORONGAN',
  employeeStatus: 'ACTIVE',
  site: 'JEPARA',
  position: 'Operator Produksi',
  joinDate: '2026-01-01',
  gender: 'MALE',
}

const idCardEmployee: EmployeeIdCardItem = {
  uid: '11111111-1111-4111-8111-111111111111',
  employeeNumber: 'RST-TEST-02',
  fullName: 'Karyawan Dengan Foto',
  employeeType: 'BULANAN',
  employeeStatus: 'ACTIVE',
  site: 'JEPARA',
  position: 'Administrasi',
  productionModule: 'Modul A',
  productionSection: 'Linting',
  photo: {
    uid: '22222222-2222-4222-8222-222222222222',
    url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAarVyFEAAAAASUVORK5CYII=',
  },
  machineReadable: {
    version: 1,
    barcodePayload: 'RAW-BARCODE-02',
    qrPayload: 'RAW-QR-02',
  },
}

describe('EmployeeIdCard', () => {
  it('merender QR dari raw barcode dan mempertahankan aksi output', async () => {
    const screen = await render(<EmployeeIdCard employee={employee} />)
    await expect
      .element(screen.getByLabelText('QR RST-TEST-01'))
      .toBeInTheDocument()
    await expect.element(screen.getByText('RSTTEST01')).toBeInTheDocument()
    await expect
      .element(screen.getByRole('button', { name: 'Cetak ID card' }))
      .toBeInTheDocument()
    await expect
      .element(screen.getByRole('button', { name: 'Unduh SVG' }))
      .toBeInTheDocument()
  })

  it('memakai photo.url dan QR payload exact dari kontrak ID Card', async () => {
    const screen = await render(
      <EmployeeIdCardFace employee={idCardEmployee} />
    )
    await expect
      .element(screen.getByAltText('Foto Karyawan Dengan Foto'))
      .toHaveAttribute('src', idCardEmployee.photo?.url)
    await expect
      .element(screen.getByLabelText('QR RST-TEST-02'))
      .toBeInTheDocument()
    await expect.element(screen.getByText('RAW-QR-02')).toBeInTheDocument()
    await expect
      .element(screen.getByText('Site Jepara - Linting', { exact: true }))
      .toBeVisible()
    await expect
      .element(screen.getByText('Linting', { exact: true }))
      .not.toBeInTheDocument()
    await expect
      .element(screen.getByText('Modul A', { exact: true }))
      .not.toBeInTheDocument()
    const photo = screen.getByAltText('Foto Karyawan Dengan Foto').element()
    expect(getComputedStyle(photo).objectFit).toBe('contain')
    expect(getComputedStyle(photo).borderRadius).toBe('0px')
    expect(getComputedStyle(photo).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(photo.getBoundingClientRect().height).toBe(104)
    const decoration = document.querySelector('.employee-id-card > svg')!
    expect(decoration.querySelectorAll('path')).toHaveLength(4)
  })

  it('merender varian Training tanpa avatar atau foto', async () => {
    const training = {
      ...idCardEmployee,
      uid: '33333333-3333-4333-8333-333333333333',
      employeeType: 'TRAINING' as const,
      fullName: 'Peserta Training',
      photo: undefined,
    }
    const screen = await render(<EmployeeIdCardFace employee={training} />)
    await expect
      .element(screen.getByText('Kartu Identitas'))
      .toBeInTheDocument()
    await expect
      .element(screen.getByAltText('Foto Peserta Training'))
      .not.toBeInTheDocument()
  })

  it('Training tetap tanpa foto meskipun data foto tersedia', async () => {
    const screen = await render(
      <EmployeeIdCardFace
        employee={{ ...idCardEmployee, employeeType: 'TRAINING' }}
      />
    )
    await expect
      .element(screen.getByAltText('Foto Karyawan Dengan Foto'))
      .not.toBeInTheDocument()
    await expect
      .element(screen.getByText('Kartu Identitas'))
      .toBeInTheDocument()
  })

  it('potret, identitas panjang dan QR tetap muat di dalam kartu', async () => {
    await render(
      <EmployeeIdCardFace
        employee={{
          ...idCardEmployee,
          fullName: 'KARYAWAN FIKTIF DENGAN NAMA PANJANG SEKALI',
          productionSection: 'Bagian Produksi Dengan Nama Panjang',
          productionModule: 'Modul Produksi B',
        }}
      />
    )
    const card = document.querySelector('.employee-id-card')!
    const bounds = card.getBoundingClientRect()
    for (const element of card.querySelectorAll(
      'img, h2, p, svg[aria-label]'
    )) {
      const rect = element.getBoundingClientRect()
      expect(rect.top).toBeGreaterThanOrEqual(bounds.top)
      expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom)
    }
    const content = card.querySelector(':scope > div')!
    const sections = [...content.children].map((element) =>
      element.getBoundingClientRect()
    )
    for (let index = 1; index < sections.length; index += 1) {
      expect(sections[index].top).toBeGreaterThanOrEqual(
        sections[index - 1].bottom
      )
    }
    expect(
      card.querySelector('svg[aria-label]')?.getBoundingClientRect().height
    ).toBe(62)
  })

  it('avatar tanpa foto tetap bulat dengan navy dan inisial', async () => {
    const screen = await render(<EmployeeIdCardFace employee={employee} />)
    const initials = screen.getByText('KF', { exact: true }).element()
    expect(initials.parentElement?.className).toContain('rounded-full')
    expect(initials.parentElement?.className).toContain('bg-primary')
    expect(
      document
        .querySelector('.employee-id-card > svg')
        ?.querySelectorAll('path')
    ).toHaveLength(4)
  })

  it.each([false, true])(
    'SVG unduhan mengikuti aturan foto dan ornamen (Training: %s)',
    async (training) => {
      let downloaded: Blob | undefined
      const createUrl = vi
        .spyOn(URL, 'createObjectURL')
        .mockImplementation((blob) => {
          downloaded = blob as Blob
          return 'blob:synthetic-id-card'
        })
      const revokeUrl = vi
        .spyOn(URL, 'revokeObjectURL')
        .mockImplementation(() => {})
      const anchor = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => {})
      try {
        const screen = await render(
          <EmployeeIdCard
            employee={
              training
                ? { ...idCardEmployee, employeeType: 'TRAINING' }
                : idCardEmployee
            }
          />
        )
        await screen.getByRole('button', { name: 'Unduh SVG' }).click()
        await expect.poll(() => downloaded).toBeDefined()
        const svg = await downloaded!.text()
        expect(svg).toContain('Site Jepara - Linting')
        expect(svg).not.toContain('Modul A')
        if (training) {
          expect(svg).not.toContain('width="294" height="272"')
          expect(svg).toContain('KARTU IDENTITAS')
          expect(svg).not.toContain('M0 0h540v206')
        } else {
          expect(svg).toContain(
            'width="294" height="272" preserveAspectRatio="xMidYMax meet"'
          )
          expect(svg).toContain('M0 0h540v206')
        }
        expect(svg).not.toContain('photoClip')
        expect(svg).not.toContain('xMidYMid slice')
      } finally {
        createUrl.mockRestore()
        revokeUrl.mockRestore()
        anchor.mockRestore()
      }
    }
  )

  it('belakang hanya memuat QR besar dengan payload yang sama dan ID karyawan', async () => {
    const screen = await render(
      <>
        <EmployeeIdCardFace employee={idCardEmployee} />
        <EmployeeIdCardBackFace employee={idCardEmployee} />
        <div data-testid='expected-qr'>
          <QRCodeSVG
            value={idCardEmployee.machineReadable.qrPayload}
            level='M'
            marginSize={4}
          />
        </div>
      </>
    )
    const back = document.querySelector('.employee-id-card-back')!
    expect(back.textContent?.trim()).toBe(idCardEmployee.employeeNumber)
    expect(back.querySelectorAll('img')).toHaveLength(0)
    await expect
      .element(screen.getByLabelText('QR belakang RST-TEST-02'))
      .toHaveClass('h-[49mm]')
    const frontQr = document.querySelector(
      '[data-testid="expected-qr"] path:last-child'
    )
    const backQr = back.querySelector(
      'svg[aria-label^="QR belakang"] path:last-child'
    )
    expect(backQr?.getAttribute('d')).toBe(frontQr?.getAttribute('d'))
  })

  it('pilihan depan dan belakang memperbarui sisi sebelum membuka cetak', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    try {
      const screen = await render(<EmployeeIdCard employee={employee} />)
      await screen.getByRole('button', { name: 'Cetak ID card' }).click()
      await screen.getByRole('menuitem', { name: 'Cetak Belakang' }).click()
      await expect.poll(() => print.mock.calls.length).toBe(1)
      expect(
        document
          .querySelector('.id-card-print-root')
          ?.getAttribute('data-print-side')
      ).toBe('back')
      await expect
        .element(screen.getByRole('menuitem', { name: 'Cetak Belakang' }))
        .not.toBeInTheDocument()
      await screen.getByRole('button', { name: 'Cetak ID card' }).click()
      await screen.getByRole('menuitem', { name: 'Cetak Depan' }).click()
      await expect.poll(() => print.mock.calls.length).toBe(2)
      expect(
        document
          .querySelector('.id-card-print-root')
          ?.getAttribute('data-print-side')
      ).toBe('front')
    } finally {
      print.mockRestore()
    }
  })

  it('lembar belakang mencerminkan slot termasuk ruang kosong dan hanya mencetak sisi belakang', async () => {
    await render(
      <IdCardPrintSheet
        items={[
          idCardEmployee,
          { ...idCardEmployee, uid: 'back-2', employeeNumber: 'RST-TEST-03' },
        ]}
        generatedAt='2026-12-05T00:00:00.000Z'
        side='back'
      />
    )
    expect(document.querySelectorAll('.employee-id-card-back')).toHaveLength(2)
    expect(
      [...document.querySelectorAll('.employee-id-card-back p')].map(
        (element) => element.textContent?.trim()
      )
    ).toEqual(['RST-TEST-03', 'RST-TEST-02'])
    expect(
      [...document.querySelectorAll('.id-card-print-slot')].map((slot) =>
        slot.getAttribute('data-card-uid')
      )
    ).toEqual([null, null, null, 'back-2', idCardEmployee.uid])
    expect(
      document
        .querySelector('.id-card-batch-print-root')
        ?.getAttribute('data-print-side')
    ).toBe('back')
    expect(
      document.querySelector('.id-card-batch-print-root')?.textContent
    ).not.toContain(idCardEmployee.fullName)
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 10])(
    'memasangkan semua slot depan-belakang untuk %s kartu tanpa membalik urutan halaman',
    async (count) => {
      const items = Array.from({ length: count }, (_, index) => ({
        ...idCardEmployee,
        uid: `duplex-${index}`,
        employeeNumber: `DEMO-${index}`,
      }))
      await render(
        <>
          <IdCardPrintSheet
            items={items}
            generatedAt='2026-12-05T00:00:00Z'
            side='front'
            backOffset={{ x: 1, y: -0.5 }}
          />
          <IdCardPrintSheet
            items={items}
            generatedAt='2026-12-05T00:00:00Z'
            side='back'
            backOffset={{ x: 1, y: -0.5 }}
          />
        </>
      )
      const fronts = document.querySelectorAll(
        '[data-print-side="front"] .id-card-print-page'
      )
      const backs = document.querySelectorAll(
        '[data-print-side="back"] .id-card-print-page'
      )
      expect(fronts.length).toBe(Math.ceil(count / 5))
      expect(backs.length).toBe(fronts.length)
      fronts.forEach((front, index) => {
        const slots = (sheet: Element) =>
          [...sheet.querySelectorAll('.id-card-print-slot')].map((slot) =>
            slot.getAttribute('data-card-uid')
          )
        expect(slots(backs[index])).toEqual(slots(front).reverse())
        expect(
          (front.querySelector('.id-card-print-row') as HTMLElement).style
            .transform
        ).toBe('')
        expect(
          (backs[index].querySelector('.id-card-print-row') as HTMLElement)
            .style.transform
        ).toBe('translate(1mm, -0.5mm)')
        expect(
          backs[index]
            .querySelector('.employee-id-card-back')
            ?.getAttribute('style')
        ).toBeNull()
      })
    }
  )

  it('membagi data cetak menjadi lima kartu dalam satu baris A4 landscape', async () => {
    const items = Array.from({ length: 7 }, (_, index) => ({
      ...idCardEmployee,
      uid: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      employeeNumber: `RST-${index + 1}`,
      machineReadable: {
        version: 1 as const,
        barcodePayload: `BARCODE-${index + 1}`,
        qrPayload: `QR-${index + 1}`,
      },
    }))
    await render(
      <IdCardPrintSheet items={items} generatedAt='2026-08-08T00:00:00.000Z' />
    )
    expect(document.querySelectorAll('.id-card-print-page')).toHaveLength(2)
    expect(document.querySelectorAll('.id-card-print-row')).toHaveLength(2)
    expect(document.querySelectorAll('.employee-id-card')).toHaveLength(7)
    expect(
      document.querySelectorAll(
        '.id-card-print-page:first-child .id-card-print-row .employee-id-card'
      )
    ).toHaveLength(5)
  })
})
