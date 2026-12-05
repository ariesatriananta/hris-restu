# Pengukuran dan pengurangan request HRIS

## Cakupan tahap 1–2

- Tidak mengubah SQL, index, schema, pool database, cron, atau jumlah instance Node.
- Interval scanner, summary terminal Produksi, dan progress Payroll tidak diubah.
- Cache frontend daftar karyawan 30 detik; KPI summary dan onboarding-readiness 60 detik. Ini masa data dianggap segar, **bukan interval polling**. Query aktif yang sudah stale diperbarui saat fokus/reconnect/mount sesuai perilaku React Query. Halaman yang terus terbuka tidak otomatis memuat ulang setiap 60 detik.
- Invalidasi setelah perubahan karyawan/kontrak tetap langsung berlaku walaupun cache masih segar. Lookup referensi tidak ikut dimuat ulang setiap penyimpanan karyawan/kontrak.
- Simpan dokumen menyegarkan dokumen, detail, daftar karyawan dan ID Card; tidak menghitung ulang KPI, kontrak, atau readiness yang tidak bergantung pada dokumen.
- Perubahan penugasan Shift, pekerjaan/tarif Produksi menyegarkan cache employee onboarding-readiness. Preview koreksi/pembatalan Produksi tidak meng-invalidasi data karena belum ada perubahan tersimpan.
- Query daftar, KPI dan readiness meneruskan AbortSignal ke Axios. Request lama dibatalkan ketika tidak lagi diamati, misalnya pencarian/filter berubah. Pembatalan browser **tidak menjamin SQL yang sudah berjalan ikut berhenti**.
- Perubahan oleh pengguna lain tetap mengikuti cache/fokus/reconnect/mount; tidak ada janji pembaruan real-time. Validasi API saat melakukan aksi tetap memakai kondisi server saat itu.

## Pengukuran production

`API_PERFORMANCE_LOGGING=true` aktif secara default pada `NODE_ENV=production`; set `false` dan restart/redeploy untuk menonaktifkan. Tidak perlu mengubah database. Nilai di `.env` lokal tidak diubah oleh patch ini.

Middleware mengukur tiga endpoint GET: `/api/employees`, `/api/employees/summary`, `/api/employees/onboarding-readiness`. Log memakai label tetap, tidak menyimpan URL/query, nama, UID karyawan, NIK, identitas user, IP, token, header maupun payload.

Contoh bentuk log (angka ilustrasi):

```json
{"event":"api.endpoint_metrics","endpoint":"employees.onboarding-readiness","windowMs":61000,"requests":12,"errors4xx":0,"errors5xx":0,"aborted":0,"slow":2,"avgMs":320,"maxMs":1200}
```

- `requests`: request yang selesai/terputus dalam bucket sebelumnya; abort tidak dihitung dua kali sebagai response selesai.
- `avgMs`/`maxMs`: durasi respons, bukan waktu CPU atau waktu SQL terpisah. `slow`: durasi minimal 1.000 ms. `errors4xx`/`errors5xx`: response selesai dengan status tersebut.
- Maksimal satu ringkasan per endpoint per 60 detik **per proses**, diterbitkan ketika request berikutnya selesai. Tidak ada timer, worker, proses tambahan, akses DB atau penyimpanan file khusus untuk metrik.
- Bucket terakhir belum tentu terbit saat traffic berhenti dan hilang ketika proses restart. Ini diagnostik ringan, bukan pencatatan audit lengkap. Jumlah dalam log tidak langsung membuktikan jumlah instance atau penyebab NPROC tinggi.

## Verifikasi setelah deploy oleh Owner

1. Di browser Network, buka Data Karyawan lalu pindah fokus kembali dalam 30 detik. Daftar/KPI/readiness yang sudah berhasil dimuat tidak perlu request ulang. Setelah 60 detik, pindah fokus: KPI/readiness harus dapat diperbarui.
2. Coba pencarian berturut-turut. Request terdahulu yang masih berlangsung dapat berstatus cancelled; hasil terakhir harus sesuai filter terbaru.
3. Simpan perubahan karyawan/kontrak, lalu cek daftar, KPI dan readiness. Simpan dokumen: detail/dokumen ikut diperbarui tanpa request ulang KPI/readiness.
4. Simpan penugasan Shift/pekerjaan, kembali ke daftar karyawan: cache readiness harus invalid dan dimuat ulang. Preview tanpa simpan tidak perlu memicu refetch massal.
5. Periksa Runtime Logs untuk `api.endpoint_metrics` saat penggunaan normal. Bandingkan jumlah request per durasi pengamatan, avg/max durasi dan error dengan tingkat pengguna serta kegiatan yang setara. Catat CPU/RAM/NPROC di panel pada waktu yang sama; jangan menyamakan durasi request dengan CPU.
6. Bila durasi readiness tetap tinggi meski request berkurang, tahap berikutnya adalah analisis query dengan EXPLAIN. Bila NPROC tetap tinggi saat traffic rendah, periksa instance/domain utama/www dan aplikasi lain pada paket Hostinger. Tahap ini belum melakukan pengukuran langsung di hosting.

Rollback kode mengembalikan kebijakan cache/invalidasi sebelumnya. Logging dapat dimatikan sendiri lewat konfigurasi; tidak ada migrasi yang perlu dibalik.
