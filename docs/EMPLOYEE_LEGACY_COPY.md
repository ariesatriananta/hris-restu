# Copy ke Sistem Lama

Di **Data Karyawan**, centang karyawan yang ingin dipindahkan lalu klik
**Copy ke Sistem Lama**. Buka spreadsheet lama dan tekan **Ctrl+V** pada sel
pertama kolom **Timestamp** di baris kosong. Header tidak disalin.

- Pilihan tetap tersimpan saat mengganti pencarian, filter, atau halaman. Aksi
  copy mencakup seluruh pilihan tersebut, maksimal 500 karyawan sekali proses.
  Gunakan tombol hapus pilihan pada toolbar untuk mulai memilih ulang.
- Hasil berisi 17 kolom sesuai format client. Nama dan alamat dikapitalisasi;
  gender serta pendidikan dipetakan ke label sistem lama.
- Timestamp adalah waktu copy dalam WIB; tanggal lahir memakai `dd/mm/yyyy`.
- NIK, KK, nomor HP dan RT/RW dipertahankan sebagai teks. Clipboard membawa
  tabel HTML untuk spreadsheet dan teks bertab sebagai fallback. Fallback teks
  memakai penanda apostrof agar identitas tidak dibulatkan atau nol awal hilang.
- Kolom KTP memakai kabupaten/kota **alamat KTP**, bukan tempat lahir atau site:
  Semarang (termasuk Kabupaten/Kota Semarang) menjadi `SEMARANG`, lainnya `NON`.
  Kabupaten/kota yang belum diketahui dibiarkan kosong.
- Foto KTP/KK memakai tautan dokumen `ACTIVE` terbaru, baik Drive maupun upload
  file. Dokumen kosong dibiarkan kosong; nomor HP kosong menjadi `-`.

Endpoint `POST /employees/legacy-copy` hanya membaca data. Memerlukan
`employees.view` dan akses site untuk seluruh pilihan. Tidak ada perubahan
schema, upload ulang dokumen, atau pengiriman otomatis ke sistem lama.
