# Export Master Karyawan

Buka menu **... → Export Excel** pada halaman **Data Karyawan**. Export mengikuti pencarian,
site, jenis, status, modul dan bagian produksi yang sedang dipilih, untuk seluruh
halaman hasil. Filter status bawaan Aktif tetap berlaku sampai pengguna menggantinya.

File `.xlsx` memuat:

- **Data Karyawan**: satu baris per karyawan, identitas, kontak, alamat, kontak
  darurat, penempatan saat ini, jenis/status, tanggal kerja/resign, BPJS, rekening,
  NPWP, kontrak terakhir, tautan foto/KTP/KK, dan catatan operasional.
- **Info Export**: waktu WIB, pengguna, jumlah karyawan, filter, dan aturan sumber.

NIK, KK, BPJS, rekening, NPWP, nomor telepon, barcode dan RT/RW disimpan sebagai
teks. Tanggal memakai tipe tanggal Excel dengan tampilan `dd/mm/yyyy`. Nilai yang
belum tersedia tetap kosong. Header dibekukan dan tersedia autofilter.

Kontrak terakhir dipilih dari kontrak selain `CANCELLED`, menurut tanggal mulai
terbaru lalu ID terbaru sebagai tie-breaker. Draft atau kontrak terjadwal bisa
menjadi kontrak terakhir; statusnya ikut ditampilkan. Ini bukan daftar seluruh
histori kontrak. Tautan KTP/KK memakai dokumen `ACTIVE` terbaru. Metadata mentah
import tidak dimasukkan sebagai catatan.

Endpoint `GET /employees/export.xlsx` memerlukan `employees.view`, mengikuti akses
site pengguna, dan hanya membaca database. Maksimal 20.000 karyawan per file;
hasil yang lebih besar ditolak dengan pesan mempersempit filter, tidak dipotong
diam-diam. File kosong tetap berisi header dan informasi export.
