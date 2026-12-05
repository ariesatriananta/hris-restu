# Transisi Training ke Borongan terjadwal

## Alur HR

Contoh: hari ini 5 Desember 2026, kontrak Training berakhir normal pada
6 Desember, dan Borongan mulai 7 Desember.

1. Buat **Jadwalkan Mutasi**, pilih perubahan jenis ke **Borongan**, tanggal
   efektif **7 Desember**, serta penempatan tujuan pada **site yang sama**.
2. Pada daftar mutasi terjadwal atau detail karyawan, pilih **Siapkan PKWT**.
   Form mengisi PKWT, tanggal mulai sesuai mutasi, dan periode awal 12 bulan.
   Periode akhir masih dapat disesuaikan selama tidak bertabrakan.
3. Simpan draft, lalu dari daftar Kontrak pilih **Jadwalkan**. Aktivasi langsung
   hanya dapat dijalankan ketika sudah mencapai tanggal mulai.
4. Pastikan satu Shift, satu pekerjaan utama Produksi, dan tarif Borongan aktif
   tersedia untuk tanggal mulai. Jika cron terlambat, kesiapan diperiksa juga
   pada hari eksekusi.
5. Sampai 6 Desember, profil dan histori tetap Training. Cron lifecycle pada
   7 Desember mengakhiri kontrak Training, menerapkan mutasi, serta mengaktifkan
   PKWT dalam satu transaksi. Nomor/UID karyawan tetap sama.

PKWT dapat dipersiapkan/cetak sebelum transisi menggunakan penempatan tujuan
yang divalidasi. Prasyarat cetak biasa seperti NIK, alamat, dan pengaturan PKWT
tetap berlaku. Snapshot cetak tidak membuat histori penempatan masa depan.

## Batas dan koreksi

- Hanya Training ke Borongan, site sama, dan tanggal berurutan tepat H+1 dari
  akhir normal kontrak Training ACTIVE/EXPIRED. Kontrak tanpa akhir, tanggal
  bertabrakan/jeda, serta resign/terminasi terjadwal tidak termasuk alur ini.
- Satu jadwal hanya boleh terkait satu PKWT yang belum dibatalkan. Hubungan
  disimpan server pada `employee_contracts.terms_json.scheduledTrainingTransition`;
  client tidak boleh memasok metadata ini. Tidak memerlukan perubahan schema.
- Batalkan PKWT terkait terlebih dahulu sebelum mengubah/membatalkan jadwal
  mutasi atau membatalkan/menterminasi kontrak Training sumber. Untuk mengubah
  jenis/tanggal mulai PKWT terkait, batalkan dan siapkan ulang dari jadwal.
- Jika transisi gagal, seluruh perubahan transisi dibatalkan dan jadwal menjadi
  FAILED. Perbaiki alasan yang ditampilkan, lalu pilih **Coba lagi**. Eksekusi
  ulang mempertahankan tanggal efektif asli dan tidak menggandakan histori.
- Siapkan dan jadwalkan PKWT sebelum tanggal efektif. Jadwal lama yang telah
  gagal tanpa PKWT terkait dapat memiliki histori yang sudah berubah akibat
  rekonsiliasi biasa; Coba lagi tetap menolak jika sumbernya tidak lagi cocok.
  Periksa kondisi aktual, batalkan rencana yang tidak berlaku, dan lakukan
  penjadwalan/koreksi melalui alur HR yang sesuai. Jangan mengubah histori lewat
  SQL untuk memaksa jadwal lama.
- Jika cron terlambat melewati seluruh periode PKWT, aktivasi ditolak. HR perlu
  membatalkan PKWT/rencana tersebut dan memeriksa penyelesaian histori aktual.

## Verifikasi pengembangan

`scripts/test-scheduled-training-transition.mjs` memakai schema lengkap dan
database sekali pakai pada localhost port 33479, tanpa membaca `.env` dan tanpa
menerima URL database. Script menguji API pembuatan jadwal/PKWT, guard tanggal,
keterkaitan, cetak sebelum tanggal efektif, edit kontrak terkait, aktivasi batch,
eksekusi cron atomik, rollback kesiapan, retry terlambat, serta replay;
database scratch dihapus di akhir. Akun dan server scratch harus disediakan
terpisah sesuai konfigurasi eksplisit pada script.

Jalankan dari root:

```powershell
node --import=./apps/api/node_modules/tsx/dist/loader.mjs scripts/test-scheduled-training-transition.mjs
```

Deployment kode tidak menjalankan import, migration, atau perubahan data
operasional. Cron lifecycle yang sudah ada tetap harus aktif untuk memproses
jadwal pada tanggal efektif WIB.
