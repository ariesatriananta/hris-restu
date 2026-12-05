# Resign / PHK Multiple

Di halaman **Kontrak Karyawan**, pilih maksimal 50 baris kontrak lalu klik
**Resign / PHK Multiple**. Pilih satu kontrak sumber per karyawan, dengan status
Aktif atau Berakhir.

Kontrak sumber harus merupakan kontrak terakhir. Kontrak lanjutan yang masih
terbuka harus diselesaikan terlebih dahulu agar tidak aktif sesudah karyawan keluar.

1. Isi aksi, tanggal efektif, dan alasan bersama; klik **Terapkan ke semua baris**.
2. Sesuaikan aksi, tanggal, atau alasan pada masing-masing baris bila perlu.
3. Klik **Tinjau batch**. Perbaiki atau keluarkan baris tidak valid, lalu tinjau ulang.
4. Klik **Konfirmasi batch**, periksa jumlah resign/PHK, lalu **Simpan seluruh batch**.

Preview tidak menyimpan perubahan. Saat menyimpan, server memeriksa ulang dan
menjalankan seluruh permintaan dalam satu transaksi. Jika satu baris gagal,
seluruh penyimpanan batch dibatalkan. Mengubah baris membatalkan hasil preview.

## Tanggal dan status

- Tanggal memakai hari bisnis Asia/Jakarta. Tanggal lampau ditolak; gunakan alur
  koreksi individual yang sudah tersedia untuk koreksi historis.
- Tanggal hari ini: resign menghasilkan status karyawan `RESIGNED`; PHK/terminasi
  menghasilkan `INACTIVE`. Aturan lifecycle kontrak individual tetap berlaku.
- Kontrak sumber `EXPIRED` hanya dapat diproses hari ini untuk karyawan yang masih
  `ACTIVE`, melalui alur penutupan kontrak berakhir. Kontrak tetap `EXPIRED`.
- Tanggal mendatang hanya menerima kontrak sumber `ACTIVE`, masih mencakup tanggal
  efektif, dan merupakan kontrak terbaru sesuai aturan penjadwalan yang berlaku.
  Data karyawan belum berubah sampai cron lifecycle menerapkan jadwal.
- Jadwal mutasi atau perubahan status terbuka (`SCHEDULED`/`FAILED`) menghalangi
  proses agar tidak meninggalkan perubahan terjadwal yang bertentangan.
- Penjadwalan disimpan atomik bersama batch. Penerapan pada tanggal efektif
  mengikuti cron perubahan status yang sudah ada, per karyawan; kegagalan cron
  ditangani melalui pemeriksaan dan retry jadwal individual.

## Teknis

Memerlukan izin `employees.manage` dan akses site karyawan. Tidak memerlukan
perubahan schema atau migrasi.

- `POST /employees/contracts/batch/status-change-preview`
- `POST /employees/contracts/batch/status-change`

Kedua endpoint menerima `{ items: [{ contractUid, action, effectiveDate, reason }] }`.
`action` berupa `RESIGN` atau `TERMINATE`; tanggal berformat `YYYY-MM-DD` dan alasan
wajib diisi maksimal 500 karakter. Identifier kontrak menggunakan UID publik.
