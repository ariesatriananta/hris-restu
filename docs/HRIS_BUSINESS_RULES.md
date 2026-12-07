## Konteks produk

Project ini adalah HRIS internal PT Restu Sejati Inti Abadi untuk tiga site operasional: Jepara, Semarang, dan Klaten. Fokus utama sesuai PRD:

- master dan histori karyawan;
- PKWT, ID card, dan dokumen karyawan;
- attendance masuk/pulang melalui scan barcode di browser HP;
- setoran produksi borongan melalui scanner barcode USB;
- tarif pekerjaan borongan yang berbeda dan memiliki histori per site;
- payroll borongan, simulasi, approval, closing, snapshot, slip gaji, dan histori;
- fondasi shift dan payroll bulanan untuk staff/non-produksi;
- role-based access, site-based access, dan audit trail.
  Jumlah pekerja borongan diperkirakan sekitar 400 orang per site. Halaman operasional harus cepat, jelas, tahan terhadap input berulang, dan nyaman digunakan pada jam kerja.

## Aturan bisnis penting

- Perbantuan Antar-Site berlaku untuk Borongan/Training aktif. Nomor karyawan,
  kontrak, status, dan penempatan master tetap site asal. Tanggal mulai wajib;
  tanggal selesai boleh kosong sampai HR mengakhiri perbantuan. Hari terakhir
  di site tujuan bersifat inklusif; hari berikutnya otomatis kembali ke asal.
  Tidak boleh ada dua penugasan yang bertumpang-tindih. Absen, kalender/shift,
  modul/bagian, pekerjaan, tarif, hasil kerja, dan payroll mengikuti site efektif
  pada tanggal kerja. Training memakai upah harian tujuan yang dicatat saat
  penugasan; hasil produksinya tetap tidak menjadi upah borongan. Komponen
  berulang dan pinjaman tetap di asal. BPJS Borongan tetap memakai aturan/UMK
  asal dan hanya dipotong satu kali per bulan; pengalihan ke payroll tujuan
  harus dikonfirmasi HR jika penghasilan asal tidak mencukupi. Perubahan jadwal
  tidak boleh menimpa absen/produksi/finalisasi/payroll yang sudah diproses.

- Pocokan adalah penanda administratif kondisi terakhir pada Master Karyawan,
  bukan jenis karyawan atau skema upah baru. Data lama dan registrasi/import baru
  default bukan Pocokan. Asal Pabrik opsional (maksimal 150 karakter) dan
  dikosongkan ketika Pocokan diubah menjadi Tidak. Penanda ini tidak mengubah
  kelayakan, tarif, perhitungan Attendance/Produksi/Payroll, kontrak, atau BPJS;
  aturan jenis karyawan dan status yang sudah ada tetap berlaku. Perubahan
  dicatat melalui audit yang ada, tanpa histori periode Pocokan terpisah.

- Koreksi klasifikasi Klaten, 25 November 2026: 722 baris sumber `NON AKTIF`
  ternyata calon yang belum pernah bekerja. Pemindahan ke Rekrutmen hanya untuk
  hash import yang disepakati dan status saat ini INACTIVE; 395 Aktif dan 2.608
  Resign tidak ikut. Snapshot lengkap sumber dan dokumen tetap disimpan pada
  kandidat; nomor sequence tidak diturunkan. Owner menjalankan migration dan
  SQL pemindahan terpisah setelah preview, bukan menjalankan ulang import awal.
- Kandidat migrasi boleh menyimpan data yang belum diketahui sebagai NULL,
  termasuk consent dan tanggal pengajuan. Ini bukan kelonggaran form publik:
  pendaftaran baru tetap wajib lengkap dan Turnstile tetap berlaku. Dokumen
  Drive kandidat migrasi tetap eksternal; file R2 normal tidak dipindahkan.
- Konversi kandidat migrasi tetap mewajibkan data inti dan KTP/KK yang valid;
  foto profil boleh ditambahkan setelah menjadi karyawan. Tanggal kerja/fase
  pada sumber tidak otomatis menjadi tanggal mulai kerja baru. Nomor PSLO lama
  yang valid dipertahankan jika belum dipakai; placeholder LEG-KLT diganti
  nomor operasional dari generator. Snapshot asal tetap pada kandidat yang
  terhubung, tanpa mengecualikan karyawan baru dari onboarding normal.

- Waktu bisnis memakai Asia/Jakarta (WIB), terlepas dari timezone OS Hostinger.
  Timestamp teknis dari default SQL/API disimpan UTC dan dikirim dengan `Z`;
  UI serta filter tanggal metadata memakai hari WIB. Kolom DATE/TIME kontrak,
  shift, tanggal kerja dan tanggal efektif tidak digeser. Wall-clock operasional
  Attendance/Produksi yang sudah berkontrak WIB tetap memakai konversi WIB
  eksplisit, bukan mengikuti `NOW()`/`CURDATE()` session UTC. Rincian dan batasan
  histori: [TIMEZONE_WIB.md](TIMEZONE_WIB.md).

- Dokumen karyawan memiliki tepat satu sumber: upload R2 atau tautan file
  Google Drive HTTPS tervalidasi. Tautan eksternal tidak dimasukkan ke tabel
  `files`; tidak memalsukan tipe/ukuran file. Preview memiliki tombol buka
  langsung; permission/site tetap diperiksa API. Import tautan legacy memakai
  UID deterministik dan tidak menimpa dokumen existing atau keputusan arsip.

- Jenis karyawan operasional: `BORONGAN`, `HARIAN`, `BULANAN`, dan `TRAINING`.
- Master `LEGACY_UNKNOWN` berlabel `-` adalah marker arsip import Owner, selalu
  nonaktif dan tidak menjadi pilihan registrasi/mutasi/onboarding operasional.
  Arsip ini bukan peserta Attendance/Produksi/Payroll. Labelnya pada data arsip
  tampil `-`, bukan menambah opsi jenis karyawan ke UI.
- Fase tanggal Training/Borong: Training tidak boleh setelah Borong. Tanggal
  Training boleh sebelum join_date khusus Borongan bila join_date sama dengan
  tanggal join Borong. Alur lama dengan join_date sejak awal Training tetap valid.
  Registrasi/edit biasa tetap wajib tanggal; NULL khusus arsip legacy unknown.
- Generator Employee ID memeriksa namespace prefix/tanggal pada nomor yang sudah
  tersimpan secara global, termasuk karyawan pindah site atau join_date yang
  berbeda dari tanggal dalam ID. Sequence import diselaraskan berdasarkan tanggal
  pada nomor historis; nomor arsip LEG-KLT tidak mengambil urutan registrasi biasa.
- Cutover Klaten 23 November 2026: Owner menyetujui rekonstruksi PKWT 12 bulan
  berantai bagi 395 aktif dari join_date Borong (akhir = awal berikutnya - 1 hari).
  Kontrak lama EXPIRED, satu kontrak yang mencakup baseline ACTIVE. Tidak mengklaim
  dokumen telah ditandatangani. Employment/shift/pekerjaan hanya snapshot sejak
  baseline pilot, bukan histori penempatan rekaan. Shift 06:00-15:00 Senin-Jumat;
  satu pekerjaan utama sesuai Bagian. Arsip tidak mendapat kontrak/assignment.
  Ini pengecualian import Owner satu kali, tidak mengubah onboarding normal.
  Detail dan data quality: [EMPLOYEE_KLATEN_IMPORT_RUNBOOK.md](EMPLOYEE_KLATEN_IMPORT_RUNBOOK.md).
- Skema upah memisahkan basis kalkulasi dan frekuensi pembayaran:
  `BORONGAN = PIECE_RATE/WEEKLY`, `HARIAN = TIME_BASED/WEEKLY`,
  `TRAINING = TIME_BASED/WEEKLY`, dan `BULANAN = TIME_BASED/MONTHLY`.
- Karyawan `BORONGAN` dan `TRAINING` tetap eligible untuk penugasan dan
  pencatatan Produksi selama histori employment efektifnya mengizinkan
  Produksi. Hasil Produksi Training hanya menjadi fakta monitoring dan tidak
  menjadi sumber nominal Payroll.
- Semua jenis karyawan wajib memiliki penempatan Modul dan Bagian produksi pada registrasi dan mutasi.
- Import Master Karyawan boleh memakai Employee ID dari sistem lama. Jika
  Employee ID kosong, sistem membuat nomor otomatis; jika diisi, nilainya wajib
  valid dan belum digunakan karyawan lain.
- Registrasi individual mengingat UID segera setelah simpan data utama
  berhasil, sebelum baca ulang detail dan upload lampiran. Jika foto/KTP/KK
  gagal, retry pada form yang sama melanjutkan UID tersebut melalui update,
  bukan registrasi baru. Upload dan dokumen yang sudah berhasil dipakai kembali;
  mengganti file atau nomor identitas memperbarui dokumen yang sama. Progres
  ini hanya berada di memori form, tidak menyimpan file pribadi di localStorage.
  Jika halaman ditutup/dimuat ulang, lanjutkan melalui detail/ubah karyawan yang
  sudah dibuat, bukan tambah karyawan baru.
- Saat Edit Karyawan mengubah atau mengosongkan NIK/nomor KK tanpa file baru,
  nomor pada satu dokumen KTP/KK aktif milik karyawan tersebut ikut diperbarui
  memakai UID dan file lama. Nama, tanggal, status dan catatan dokumen
  dipertahankan. Nomor yang tidak berubah tidak ditulis ulang; dokumen tidak
  dibuat bila tidak ada dokumen aktif maupun file baru. Dokumen arsip,
  expired/revoked, jenis lain dan milik karyawan lain tidak dipilih otomatis.
  Jika ada beberapa KTP/KK aktif untuk jenis yang sama, perubahan nomor/file
  jenis tersebut ditolak sebelum profil disimpan; rapikan melalui menu
  Dokumen terlebih dahulu. Perubahan profil lain tetap diperbolehkan.
  Gagal menyimpan nomor dokumen tetap memakai alur penyimpanan parsial/retry
  yang sudah ada; update yang sudah selesai diingat selama form terbuka.
- Pembuatan dokumen dari form registrasi maupun Tambah Dokumen memakai
  idempotency key yang dipertahankan selama retry pada form yang sama. API
  memakai unique UID dokumen sebagai kunci operasi: key + metadata/file/target
  sama mengembalikan dokumen yang sudah tersimpan, bukan INSERT baru. Key yang
  dipakai untuk data berbeda ditolak; muat ulang dokumen tersimpan lalu ubah
  melalui aksi Edit. Dokumen dan audit CREATE/UPDATE harus memakai transaksi
  yang sama, dengan pemeriksaan akses site setelah mengunci karyawan.
  Beberapa dokumen sejenis tetap boleh diarsipkan dengan key operasi berbeda.
  Caller API lama tanpa key tetap diterima, tetapi retry idempoten membutuhkan
  key yang sama. Tidak ada penyimpanan berkas pribadi ke localStorage atau
  pembersihan duplikat lama secara otomatis.
- Pengecualian arsip legacy import Owner (22 November 2026): `employees.join_date`
  boleh NULL bila tanggal masuk memang tidak tersedia pada sumber dan karyawan
  diarsipkan nonaktif/resign. NULL berarti tidak diketahui, bukan tanggal import;
  tanggal/histori awal tidak boleh dikarang. Registrasi, edit, koreksi registrasi
  dan import melalui API/UI biasa tetap mewajibkan tanggal valid. Read model
  menerima NULL dan menampilkan tanda kosong. Migration dijalankan Owner;
  perubahan ini tidak otomatis memasukkan arsip, mengubah status maupun membuka
  hak Attendance/Produksi. Aktifasi arsip harus didahului kelengkapan data nyata.
- Tanggal bergabung karyawan yang sudah tersimpan tidak boleh diubah melalui
  form Edit Karyawan biasa. Selama data registrasi masih memenuhi syarat
  Koreksi Data Registrasi, perubahan tanggal wajib sekaligus memperbarui
  `employees.join_date`, tanggal efektif histori `INITIAL`, dan Employee ID
  yang memuat tanggal bergabung. Koreksi ditolak bila data sudah dipakai pada
  kontrak, mutasi, penugasan Shift/pekerjaan, Attendance, Produksi, Payroll,
  atau proses operasional lain.
- Hapus permanen Master Karyawan hanya tersedia untuk `SUPER_ADMIN` dan hanya
  dipakai untuk data salah input atau data uji, bukan untuk resign maupun
  penonaktifan. Sistem wajib menampilkan preview seluruh dependensi, meminta
  alasan dan konfirmasi Employee ID, lalu memeriksa ulang dependensi di dalam
  transaksi. Penghapusan diblokir bila karyawan memiliki fakta Attendance
  (termasuk scan, koreksi, dan klasifikasi), transaksi Produksi, komponen manual
  Payroll, hasil/snapshot Payroll, atau settlement BPJS Payroll. Jika aman,
  seluruh histori administratif karyawan dihapus dalam urutan relasi yang aman;
  arsip kandidat Rekrutmen dan dokumen hasil generate tetap dipertahankan tetapi
  relasinya ke karyawan dilepas. Hasil akhir wajib tercatat pada Audit Trail.
- Hapus batch Master Karyawan mengikuti pengaman hapus permanen individual,
  khusus `SUPER_ADMIN` dengan izin `employees.manage`. Target dipilih eksplisit
  dari preview berhalaman berdasarkan site, jenis, status, dan pencarian;
  maksimal 200 UID unik per eksekusi, bukan seluruh hasil filter secara otomatis.
  Alasan dan konfirmasi `HAPUS` wajib. Seluruh target diperiksa ulang dan dihapus
  dalam satu transaksi; satu target hilang atau terblokir membatalkan semuanya.
  Proses Payroll atau finalisasi Attendance yang sedang berjalan pada site
  terkait memblokir batch. Histori administratif, termasuk kontrak aktif,
  ikut dibersihkan bila aman; arsip rekrutmen, dokumen hasil generate, dan audit
  dipertahankan. File fisik dan sequence nomor karyawan tidak direset.
- Data pelamar disimpan terpisah dari Master Karyawan. Pengiriman Form Data
  Pelamar tidak boleh membuat nomor karyawan, histori kerja, kontrak, maupun
  data operasional karyawan.
- Form Data Pelamar memakai tautan atau QR berbeda untuk setiap site. Site
  tujuan ditentukan oleh tautan, tetap ditampilkan kepada pelamar, dan tidak
  boleh diganti menjadi site lain dari form tersebut.
- Data minimal pelamar adalah nama sesuai KTP, NIK, nomor KK, jenis kelamin,
  tempat dan tanggal lahir, pendidikan terakhir menurut klasifikasi biodata
  Dukcapil, alamat sesuai KTP, nomor HP/WhatsApp, serta foto diri, KTP, dan KK.
  Nomor HP/WhatsApp wajib, sedangkan email bersifat opsional.
- Pendidikan terakhir wajib dipilih untuk pelamar dan registrasi karyawan baru.
  Data historis boleh kosong sampai diverifikasi; sistem tidak boleh menebak
  pendidikan berdasarkan jabatan, jenis karyawan, atau data lain.
- Tahap rekrutmen manual hanya `NEW`, `IN_PROGRESS`, `PASSED`, dan `REJECTED`.
  Status `CONVERTED` ditetapkan sistem setelah kandidat berhasil dibuat menjadi
  karyawan, bukan dipilih langsung oleh pengguna.
- Kandidat yang dinyatakan Lolos belum menjadi karyawan. HR wajib melengkapi
  form registrasi Master Karyawan terlebih dahulu; nomor karyawan dan histori
  awal hanya dibuat setelah registrasi lengkap berhasil disimpan.
- Kandidat Tidak Lolos boleh mendaftar kembali. Sistem harus memberi tahu
  pelamar bahwa ada lamaran terdahulu beserta alasan yang memang ditulis untuk
  pelamar. Catatan internal HR tidak boleh ditampilkan pada halaman publik.
- Data kandidat Tidak Lolos dipertahankan sebagai arsip dan tidak dihapus
  otomatis. Hanya satu lamaran yang belum selesai boleh aktif untuk NIK yang
  sama pada satu waktu.
- Form publik tetap memakai Turnstile wajib pada production, termasuk retry.
  Rate limit IP melindungi dari banjir request tanpa membatasi satu koneksi
  bersama menjadi lima pelamar per jam. Batas pemeriksaan/pengiriman berulang
  berlaku per NIK setelah verifikasi keamanan; retry dengan idempotency key
  yang sama tidak menambah kuota pengiriman NIK, tetapi tetap diperiksa
  Turnstile, batas IP dan kesamaan payload oleh service idempotency.
- Keputusan Owner 21 November 2026: berkas kandidat boleh memakai bucket yang
  sama dengan file aplikasi, dengan prefix folder terpisah. Bucket publik
  diterima beserta konsekuensinya: pemilik tautan objek dapat membuka berkas
  tanpa login. Ini menggantikan syarat lama bucket Rekrutmen wajib privat.
  API/UI tetap tidak membagikan URL objek kandidat; pembukaan melalui aplikasi
  tetap memeriksa permission Rekrutmen dan site. Turnstile tetap wajib pada
  production. Nama helper lama berawalan private dipertahankan untuk
  kompatibilitas kode; bukan jaminan ACL storage privat.
- HR Officer hanya dapat melihat dan mengelola kandidat pada site aksesnya,
  sedangkan Super Admin dapat mengelola seluruh site. Pembatasan ini wajib
  berlaku di API, bukan hanya pada menu atau tampilan.
- Kombinasi jenis kontrak dan jenis karyawan berlaku ketat: kontrak `TRAINING`
  hanya untuk jenis karyawan `TRAINING`, sedangkan `PKWT`/`PKWTT` hanya untuk
  `BORONGAN`, `HARIAN`, atau `BULANAN`.
- Mutasi yang benar-benar mengubah jenis karyawan wajib ditolak selama masih
  ada kontrak `DRAFT`, `SCHEDULED`, atau `ACTIVE`, termasuk bila label mutasinya
  `OTHER` atau `GROUP_CHANGE`. Pemeriksaan yang sama berlaku pada mutasi
  individual, batch, pembuatan jadwal, pengubahan jadwal, dan pemeriksaan ulang
  saat cron mengeksekusi jadwal (termasuk jadwal lama).
- Pengecualian transisi terjadwal Training ke Borongan: pada site yang sama,
  tanggal efektif mutasi boleh tepat H+1 dari akhir normal kontrak Training
  `ACTIVE`/`EXPIRED`. Profil dan histori saat ini tetap Training sampai tanggal
  efektif. PKWT dibuat dari jadwal tersebut dengan tanggal mulai yang sama;
  metadata keterkaitan dibuat server, bukan input pengguna. PKWT harus
  dijadwalkan sebelum transisi dieksekusi. Cron memproses akhir Training,
  mutasi, pemeriksaan Shift/pekerjaan utama/tarif Borongan, dan aktivasi PKWT
  dalam satu transaksi. Kegagalan membatalkan seluruh perubahan transisi dan
  menandai jadwal `FAILED`; aksi Coba lagi memeriksa ulang kesiapan, termasuk
  tanggal efektif asli dan hari eksekusi jika terlambat. Kontrak terkait wajib
  dibatalkan dahulu sebelum jadwal mutasi diubah/dibatalkan. Transisi lintas
  site, jeda tanggal, dan terminasi/resign terjadwal tidak termasuk pengecualian.
- Mutasi massal memeriksa ulang seluruh karyawan dalam transaksi dan ditolak
  bila salah satunya memiliki perubahan status kerja terjadwal `SCHEDULED`
  atau `FAILED`, termasuk resign maupun terminasi. Konflik membatalkan seluruh
  batch sebelum histori, penempatan, atau jadwal mutasi baru ditulis.
- Mutasi yang berpindah site menutup penugasan Shift site lama yang melintasi
  tanggal efektif pada H-1, konsisten pada individual, batch, import, dan
  eksekusi mutasi terjadwal. Cron terlambat tetap memakai tanggal efektif
  mutasi, bukan tanggal eksekusi. Penugasan site tujuan dan histori yang sudah
  berakhir dipertahankan; tidak ada penugasan baru atau perubahan fakta
  Attendance otomatis. Bila ada penugasan beda site yang mulai tepat pada atau
  setelah tanggal efektif, mutasi ditolak agar tidak menghasilkan rentang
  tanggal terbalik atau menghapus histori. Rekonsiliasi Shift, perubahan
  penempatan, histori mutasi, dan status jadwal memakai transaksi yang sama.
- Perpanjangan kontrak massal menerima maksimal 50 kontrak terakhir berstatus
  `EXPIRED`. Sistem wajib menampilkan preview per karyawan, memblokir konflik
  kontrak atau perubahan terjadwal, lalu membuat seluruh kontrak baru sebagai
  `DRAFT` dalam satu transaksi atomik. Perpanjangan tidak mengubah kontrak lama
  dan tidak boleh mengaktifkan kontrak baru tanpa pemeriksaan berikutnya.
- Kontrak terakhir untuk aksi lifecycle dan coverage mengabaikan kontrak
  `CANCELLED`. Draft perpanjangan yang dibatalkan tidak boleh menghalangi
  perpanjangan atau penyelesaian status dari kontrak sebelumnya; arsip batal
  tetap tampil pada daftar riwayat.
- Penyelesaian status dari kontrak `EXPIRED` hanya menerima tanggal efektif
  antara tanggal akhir kontrak dan hari ini (inklusif). Tanggal SQL harus
  dinormalisasi ke `YYYY-MM-DD` sebelum validasi, termasuk saat driver
  database mengembalikan objek Date.
- Hapus mutasi tidak boleh menebak tanggal akhir asli penugasan dari H-1 dan
  identitas pembuat. Bila ada Shift site sebelumnya atau pekerjaan aktif yang
  berakhir H-1, atau pekerjaan masa depan yang dibatalkan, pemulihan tanpa
  bukti asal ditolak seluruhnya. Gunakan koreksi penugasan/mutasi koreksi.
  Mutasi tanpa dependensi tersebut tetap dapat dihapus setelah seluruh
  pengaman Attendance, Produksi, Payroll dan histori berikutnya terpenuhi;
  penghapusan tidak membuka penugasan menjadi tanpa batas.
- Cetak template kontrak produksi tahap pertama hanya untuk kombinasi karyawan `BORONGAN` dengan kontrak `PKWT`.
- Kontrak `ACTIVE` tidak dapat dikoreksi periodenya. Salah aktivasi hanya dapat dibatalkan menjadi `CANCELLED` bila belum memiliki tanda tangan/lampiran dan belum digunakan oleh attendance, produksi, payroll, histori lanjutan, atau status kerja terjadwal; selain itu gunakan Terminasi lalu buat kontrak baru.
- Aktivasi kontrak membuat status karyawan `ACTIVE` efektif sejak tanggal mulai kontrak, termasuk ketika HR terlambat menjalankan aktivasi. Aktivasi ditolak bila penyelarasan mundur akan melewati histori employment yang lebih baru.
- Aktivasi kontrak hasil perpanjangan merupakan satu transaksi kesiapan kerja.
  Pembuatan perpanjangan individual maupun massal wajib menyimpan UID kontrak
  sumber pada audit agar lifecycle aktivasi memakai sumber yang sama. Untuk
  data individual lama tanpa metadata tersebut, sistem hanya boleh mengenali
  renewal secara otomatis bila kontrak `EXPIRED` berakhir tepat H-1 dari awal
  kontrak baru; kontrak baru setelah jeda tidak boleh dianggap renewal.
  Sistem wajib mengaktifkan status dan histori kerja, mempertahankan atau
  melanjutkan tepat satu penugasan Shift bagi karyawan eligible Attendance,
  serta mempertahankan atau melanjutkan tepat satu pekerjaan utama beserta
  tarif aktif bagi karyawan `PIECE_RATE` yang eligible Produksi. Bila salah satu
  komponen tidak tersedia, ambigu, nonaktif, bertumpang-tindih, atau pernah
  dikoreksi manual, seluruh aktivasi yang dipilih dibatalkan dan tidak boleh
  meninggalkan kontrak berstatus `ACTIVE` secara parsial. Untuk aktivasi
  terlambat, kesiapan tersebut wajib terpenuhi pada awal kontrak dan hari
  aktivasi. Khusus karyawan `BORONGAN` yang sama sekali belum memiliki histori
  Shift, atau hanya memiliki histori Shift site lama yang sudah ditutup sebelum
  awal kontrak karena Mutasi Site, sistem memakai tepat satu Shift aktif berkode
  `BORONGAN_DEFAULT` pada site penempatan dengan pola kerja Senin-Jumat. Bila
  pekerjaan utama sumber tidak tersedia, sistem hanya boleh memakai pekerjaan aktif berkode
  `BORONGAN-{KODE_BAGIAN}` yang sesuai Bagian Produksi dan memiliki tepat satu
  tarif aktif. Default site baru juga boleh dipakai bila seluruh assignment
  pekerjaan sebelumnya berasal dari site lama dan sudah ditutup sebelum awal
  kontrak oleh Mutasi Site; assignment lanjutan yang identik boleh diselaraskan ke awal
  kontrak. Default tidak boleh dipakai untuk menutupi histori yang ambigu.
- Penugasan Shift pertama boleh dimundurkan paling awal ke tanggal terbesar antara go-live Attendance dan awal histori employment `ACTIVE` yang eligible pada site Shift. Karyawan yang pernah memiliki assignment hanya dapat memakai form penugasan biasa mulai hari ini atau masa depan.
- Action Atur/Ganti Shift operasional juga mendukung backdate massal, maksimal
  500 karyawan dengan satu tanggal mulai, Shift, dan pola hari kerja. Backdate
  wajib memakai preview terbaru dan alasan 10-500 karakter. Setiap tanggal harus
  memiliki tepat satu histori kerja aktif eligible pada site Shift; tanggal
  tidak digeser otomatis. Seluruh batch dibatalkan jika satu karyawan terblokir
  atau data dampak berubah sejak preview. Histori dan Attendance direkonsiliasi
  melalui mekanisme historis, scan mentah dipertahankan, dan finalisasi terdampak
  ditandai untuk diulang. Produksi POSTED, periode/snapshot Payroll, Payroll
  PROCESSING, finalisasi RUNNING, serta koreksi/klasifikasi Attendance PENDING
  tetap memblokir. Onboarding dan endpoint penugasan batch biasa tetap memakai
  aturan sebelumnya; dukungan backdate operasional bukan perubahan onboarding.
- Kesalahan assignment Shift yang sudah berlaku diperbaiki melalui Koreksi Penugasan Shift historis, bukan dengan menimpa atau menghapus histori. Koreksi diterapkan langsung oleh pengguna berizin `attendance.manage_shift`, wajib memiliki alasan dan preview dampak, menyusun ulang timeline tanpa overlap, merekonsiliasi snapshot Attendance tanpa mengubah scan mentah, serta menginvalidasi finalisasi terdampak. Koreksi diblokir untuk setoran produksi `POSTED`, payroll yang sudah dihitung/disetujui/ditutup, atau finalisasi yang sedang berjalan.
- Koreksi Penugasan Shift dapat dibuat berlaku seterusnya hanya untuk assignment paling akhir. Karyawan wajib masih `ACTIVE`, eligible Attendance, dan tetap berada pada site Shift; tidak boleh ada assignment, mutasi, atau perubahan status terjadwal setelahnya. Rentang terbuka disimpan dengan `effective_to=NULL`, sedangkan rekonsiliasi Attendance dan invalidasi finalisasi hanya diproses sampai tanggal hari ini.
- Laporan Penugasan Shift merupakan snapshot baca-saja per tanggal acuan untuk
  seluruh karyawan yang eligible Attendance. Laporan memilih penugasan efektif
  secara deterministik; bila tidak ada, penugasan terakhir atau terdekat tetap
  ditampilkan agar kondisi berakhir atau belum mulai dapat dipahami. Riwayat
  kerja atau penugasan efektif yang bertumpang-tindih, site Shift yang berbeda,
  Shift nonaktif, serta hari kerja kosong wajib ditandai sebagai kondisi yang
  perlu diperiksa dan tidak boleh disamarkan sebagai penugasan siap.
- Input barcode terminal Produksi (termasuk pasangan Batil) dan Attendance
  otomatis diproses setelah input berhenti berubah selama 800 ms, tanpa polling. Enter atau tombol manual
  langsung memproses dan membatalkan timer; request bersamaan dicegah dan kegagalan
  tidak dicoba ulang otomatis. Produksi hanya memeriksa pekerja, bukan menyimpan
  setoran; Attendance mencatat sesuai mode Masuk/Pulang dan validasi yang berlaku.
- Attendance dan Produksi mendukung semua tipe master perangkat: Kamera HP,
  Scanner USB, Terminal, dan Lainnya. Tipe adalah kategori perangkat, bukan
  deteksi hardware browser. Kamera Produksi dapat memilih pekerja utama dan
  pasangan Batil; penyimpanan setoran tetap dikonfirmasi operator. Kamera
  memerlukan HTTPS/localhost dan izin browser; input manual/USB tetap tersedia.
- Kode aktivasi Attendance/Produksi tidak kedaluwarsa,
  tetapi hanya dapat digunakan sekali; kode pengganti membatalkan kode yang
  belum dipakai dan token lama hanya pada tujuan aktivasi yang dipilih.
  Aktivasi browser dipertahankan saat login habis, izin berubah, atau koneksi
  gagal; hanya penolakan eksplisit `DEVICE_SESSION_INVALID`, Putuskan manual,
  atau kehilangan data browser yang melepas aktivasi tersimpan.
- Laporan Perangkat dan Aktivitas Scan merupakan ringkasan baca-saja per
  perangkat dan periode. Kondisi aktivitas hanya dihitung dari
  `attendance_scan_events`; perangkat nonaktif, belum diaktivasi untuk
  Attendance, tanpa aktivitas, atau memiliki scan `REJECTED`/`ERROR` wajib
  dibedakan dengan bahasa yang mudah dipahami. `scan_devices.last_seen_at`
  dapat diperbarui oleh Attendance maupun Produksi sehingga hanya boleh
  ditampilkan sebagai waktu koneksi umum, bukan bukti kesehatan Attendance.
- Laporan Audit Aktivitas Pengguna membutuhkan `reports.view` dan `audit.view`,
  memakai rentang maksimal 366 hari, serta mengikuti cakupan site akun di API.
  Pengguna non-Super Admin tidak boleh melihat aktivitas global atau site di
  luar aksesnya. Ringkasan hanya menghitung tindakan yang benar-benar tersimpan
  pada `audit_logs`; laporan tidak boleh menebak status berhasil atau gagal
  karena status tersebut tidak tersedia pada sumber data.
- Ekspor Laporan Audit Aktivitas Pengguna memakai filter yang sama dengan layar
  dan tidak boleh memuat alamat IP, user agent, maupun isi `before_data` dan
  `after_data`. Ekspor tetap mencatat identitas permintaan, jumlah baris, dan
  checksum berkas pada Audit Trail.
- Klasifikasi Attendance `APPROVED` yang salah dibatalkan melalui reversal oleh pengguna berizin `attendance.approve`, bukan melalui Koreksi Attendance. Reversal wajib memiliki alasan, mempertahankan histori detail sebagai `REVERSED`, mengembalikan hari yang pernah diterapkan menjadi `ABSENT`, dan menginvalidasi finalisasi terkait. Reversal ditolak bila fakta Attendance sudah berubah, memiliki scan sukses atau setoran produksi `POSTED`, maupun sudah masuk perhitungan atau snapshot Payroll.
- Koreksi dan klasifikasi Attendance tidak boleh sama-sama berstatus `PENDING`
  untuk karyawan, site, dan tanggal yang sama. Eligibility aksi individual dan
  massal pada Monitoring Harian wajib berasal dari policy server yang sama.
- Attendance merupakan syarat setoran produksi pada business date yang sama.
- Filter Modul Produksi pada Transaksi Produksi memakai opsi modul sesuai site
  yang dipilih dan cakupan akses akun. Filter modul serta Jenis Karyawan memakai
  histori penempatan efektif pada tanggal/site transaksi, bukan data current.
  Histori ambigu tidak dipilih; filter berlaku sama pada daftar dan total.
- Tanggal go-live Attendance adalah batas inklusif fakta operasional resmi.
  Monitoring Harian, Kesiapan Attendance, serta antrean aktif Koreksi dan
  Klasifikasi hanya memproses tanggal sejak go-live. Histori sebelum go-live
  tetap dipertahankan untuk audit dan laporan, tetapi tidak dihitung sebagai
  perhatian, pekerjaan tertunda, atau target finalisasi. Request lama sebelum
  go-live tetap boleh ditolak atau dibatalkan, tetapi tidak boleh disetujui dan
  diterapkan.
- Finalisasi periode Attendance dijalankan dari Monitoring Harian untuk tepat
  satu site dalam satu proses. Pengguna dapat memilih rentang maksimal 31 hari
  kalender atau maksimal 31 tanggal tertunda paling lama sejak tanggal go-live.
- Daftar "perlu finalisasi ulang" pada Kesiapan Attendance wajib memeriksa
  kebutuhan tanggal berdasarkan histori, Shift, dan kalender terbaru. Penanda
  invalidasi lama tetap disimpan sebagai jejak audit, tetapi tidak boleh
  ditampilkan sebagai pekerjaan tertunda bila tanggal tersebut sekarang tidak
  membutuhkan finalisasi, misalnya seluruh karyawan sedang libur mingguan.
- Pratinjau finalisasi periode wajib dihitung ulang oleh server. Hanya tanggal
  yang masih siap yang boleh dijalankan; tanggal dengan masalah data, tindak
  lanjut tertunda, proses lain yang sedang berjalan, atau kuncian Payroll harus
  dilewati dengan penjelasan yang mudah dipahami.
- Setiap tanggal pada finalisasi periode tetap diproses dalam transaksi dan
  penguncian terpisah, berurutan dari tanggal paling lama. Kegagalan satu
  tanggal tidak membatalkan tanggal yang sudah berhasil dan tidak menghentikan
  tanggal berikutnya. Alasan audit diisi otomatis oleh sistem agar pengguna
  tidak perlu mengetiknya berulang kali.
- Pekerja borongan dibayar berdasarkan hasil produksi, bukan durasi kerja.
- Satu karyawan dapat melakukan setoran produksi lebih dari satu kali dalam sehari.
- Pasangan setoran Linting–Batil sementara **dihardcode hanya untuk site
  `KLATEN` dan pekerjaan `BORONGAN-LINTING`**, dengan pasangan pekerjaan
  `BORONGAN-BATIL`. Ini bukan konfigurasi master dan tidak berlaku pada
  Jepara/Semarang. Jika cakupan diperluas, ubah aturan di API dan UI bersamaan;
  jangan hanya membuka field pada frontend. Rincian ada di
  `docs/PRODUCTION_LINTING_BATIL.md`.
- Pada Scanner Klaten, scan Batil bersifat opsional dan pasangan dipilih per
  setoran. Satu input 500 PCS menghasilkan setoran Linting 500 PCS dan Batil
  500 PCS yang terhubung, disimpan atomik. Karyawan harus berbeda; keduanya
  wajib memenuhi eligibility Produksi, Attendance, penugasan pekerjaan, tarif,
  dan site yang sama. Tidak ada penugasan pekerjaan otomatis.
- Masing-masing anggota pasangan mempertahankan snapshot tarif, hasil dibayar,
  dan bruto sendiri. Potongan Linting tidak diwariskan ke Batil. Brand yang
  dicatat pada Linting dibawa ke Batil sebagai snapshot; berat dan defect hanya
  berada pada Linting. Payroll tetap mengambil transaksi masing-masing karyawan.
- Koreksi kuantitas dan void pasangan diproses bersama dalam satu transaksi;
  kuncian Payroll pada salah satu anggota memblokir keseluruhan aksi. Koreksi
  membuat transaksi pengganti dan relasi pasangan baru tanpa mengubah histori
  lama. Implementasi awal hanya mendukung koreksi jumlah; untuk mengganti partner
  lakukan void pasangan lalu scan ulang selama belum terkunci Payroll.
  Reset batch wajib mencakup seluruh pasangan/rantai revisi dan membersihkan
  relasi sebelum transaksi induk. Setoran lama tidak dipasangkan secara otomatis.
- Hasil kerja pasangan wajib dibedakan per pekerjaan: Linting 500 PCS dan Batil
  500 PCS merupakan dua hasil kerja pada 500 batang yang sama, bukan 1.000
  batang produk fisik. Total kuantitas per karyawan/pekerjaan tetap dipertahankan;
  total lintas pekerjaan adalah total hasil kerja, bukan total produk fisik.
- QC hasil Linting merupakan informasi terpisah dari kuantitas, tarif,
  potongan standar, dan Payroll. Defect tidak mengurangi hasil setoran atau
  upah; satu batang boleh memiliki beberapa defect sehingga total defect
  dapat melebihi jumlah setoran.
- Master Brand Produksi berlaku per site; Master Defect berlaku global.
  Semua pekerjaan wajib memilih Brand pada UI setoran baru maupun susulan;
  pekerjaan selain Linting hanya mengisi Brand, tanpa berat atau defect.
  API dan Excel tetap boleh tanpa Brand untuk kompatibilitas data lama.
  Keduanya menggunakan nama, status aktif, dan urutan tanpa tanggal berlaku
  atau alasan tambahan. Kode stabil dibuat otomatis dan tidak berubah.
  Master baru memakai nomor urut `BR-0001` untuk Brand dan `DF-0001` untuk
  Defect, masing-masing satu urutan global lintas site, termasuk master
  nonaktif. Setelah 9999, angka bertambah tanpa dipotong. Kode lama tetap
  dipertahankan, termasuk snapshot transaksi dan referensi import.
  Nama Brand unik per site dan nama Defect unik global, tidak membedakan
  kapital sesuai collation database. Master dinonaktifkan, bukan dihapus.
- Satu setoran Linting memiliki maksimal satu Brand dan dua sampel berat
  dalam gram positif, masing-masing maksimal dua desimal. UI mewajibkan Brand
  dan dua berat, sementara API tetap boleh menerima setoran tanpa QC untuk
  kompatibilitas. Nama/kode Brand, nama/kode/urutan Defect disnapshot pada QC
  transaksi agar perubahan master tidak mengubah histori. QC lama tidak
  di-backfill. Ringkasan UI menampilkan Net Batang (PCS mentah dikurangi total
  defect), Total Reject (jumlah seluruh defect), dan Gendel (PCS mentah / 20,
  dua desimal) sebagai informasi saja, tidak disimpan atau mengubah upah.
  Karena defect dapat tumpang tindih, Net Batang dapat bernilai negatif.
- Import Produksi menerima metadata QC opsional melalui kode Brand/Defect yang
  stabil. Template memiliki lembar referensi master aktif; file empat kolom
  lama tetap diterima. Brand divalidasi terhadap site hasil resolusi histori,
  bukan site yang ditebak dari file. QC disimpan atomik bersama seluruh batch.
- Detail QC memakai snapshot nama/kode/urutan saat setoran dibuat. Koreksi
  append-only menyalin snapshot QC asli bila pekerjaan pengganti tetap Linting,
  termasuk ketika master sudah berubah atau nonaktif. Brand asli tetap dibawa
  ke pekerjaan pengganti non-Linting, tetapi berat dan defect tidak dibawa.
  Transaksi lama tanpa QC tetap dapat dikoreksi
  tanpa kewajiban melengkapi QC. Void mempertahankan metadata QC untuk audit.
- Input Setoran Produksi Batch untuk demo khusus `SUPER_ADMIN`, diaktifkan lewat
  `PRODUCTION_BATCH_TOOLS_ENABLED` (default nonaktif). Preview maksimal 7 hari
  dan 1.000 target karyawan-hari per proses, dengan hasil acak yang ditetapkan
  pada preview. Hanya histori penempatan, Attendance, pekerjaan dan tarif yang
  eligible pada tanggal/site tersebut yang diproses; penguncian Payroll tetap
  berlaku. Target yang sudah memiliki transaksi pekerjaan itu, termasuk VOID,
  dilewati. Klaten menghasilkan pasangan Linting–Batil berbeda karyawan dengan
  PCS sama dan modul yang sama; Batil mandiri tidak dibuat oleh generator demo.
  Run memeriksa ulang kesiapan, memerlukan alasan dan konfirmasi `PROSES`,
  menyimpan atomik dengan audit serta idempotensi. Ini transaksi sungguhan,
  bukan simulasi, dan tarif/perhitungan upah tetap mengikuti master berlaku.
- Reset batch Produksi khusus `SUPER_ADMIN` boleh menghapus transaksi yang
  memiliki histori koreksi atau void. Seluruh revision sumber/pengganti,
  detail/header QC, dan detail tarif dibersihkan sebelum transaksi induk dalam
  satu transaksi. Rantai koreksi harus seluruhnya berada pada tanggal dan site
  pilihan; relasi ke transaksi di luar pilihan membatalkan batch. Permission,
  konfirmasi, alasan, audit, serta blokir periode, snapshot, dan kunci Payroll
  tetap berlaku. Script rollback owner-run
  lama yang menghapus transaksi dengan QC harus memperhitungkan FK `RESTRICT`;
  script tersebut tidak dijalankan atau diubah otomatis.
- Tarif pekerjaan berbeda per site dan memiliki periode berlaku.
- Tarif PCS dapat mempunyai tingkat progresif berdasarkan akumulasi hasil
  per karyawan, site, pekerjaan, dan tanggal bisnis. Hanya PCS di atas ambang
  yang memakai tarif tingkat berikutnya; setoran sebelumnya tidak berubah
  kuantitasnya. Setoran yang melintasi ambang menyimpan rincian per tingkat.
- Setoran susulan, koreksi, dan void sebelum Payroll dikunci menghitung ulang
  alokasi tingkat pada grup harian yang terdampak. Setelah masuk snapshot atau
  kunci Payroll, nilai produksi dan alokasinya tidak boleh diubah.
- Tarif Produksi baru selalu dibuat sebagai `DRAFT` dan baru dipakai setelah
  aktivasi eksplisit. Tarif aktif untuk site dan pekerjaan yang sama tidak boleh
  overlap; penggantian tarif menutup histori lama pada H-1.
- Penugasan pekerjaan Produksi disimpan sebagai histori, tidak dihapus atau
  ditimpa. Satu pekerja maksimal memiliki satu pekerjaan utama efektif pada
  tanggal yang sama.
- Kontrak berakhir, terminasi, resign, atau perubahan status kerja menjadi
  `INACTIVE` tidak menutup penugasan pekerjaan Produksi yang memang dibuat
  tanpa tanggal akhir. Eligibility dari histori kerja tetap memblokir setoran
  ketika karyawan tidak aktif. Penugasan hanya ditutup otomatis ketika mutasi
  membuat karyawan berpindah site atau tidak lagi eligible Produksi. Saat
  aktivasi perpanjangan, assignment utama terakhir yang berakhir tepat pada
  akhir kontrak sumber dilanjutkan sejak awal kontrak baru, termasuk histori
  hasil backfill yang sejak awal telah memiliki tanggal akhir. Jika
  assignment lanjutan dengan pekerjaan dan site yang sama sudah dibuat pada
  tanggal yang lebih akhir, tanggal mulainya diselaraskan ke awal kontrak baru;
  assignment yang pernah ditutup atau dikoreksi manual tidak dilanjutkan.
- Onboarding karyawan Produksi belum dinyatakan selesai hanya dengan kontrak
  aktif dan penugasan Shift. Karyawan `BORONGAN` atau `TRAINING` yang eligible
  Produksi wajib memiliki tepat satu pekerjaan utama aktif serta tarif aktif
  untuk kombinasi site dan pekerjaan tersebut. Penugasan awal dari onboarding
  dibuat sekaligus per site dan otomatis mengikuti Bagian Produksi melalui kode
  pekerjaan `BORONGAN-{KODE_BAGIAN}`. Tanggal mulai penugasan wajib sama dengan
  tanggal mulai kontrak aktif dan harus memiliki histori kerja eligible serta
  tarif aktif pada tanggal tersebut. Seluruh batch dibatalkan bila satu
  karyawan gagal validasi.
- Transaksi produksi menyimpan tarif dasar, rincian tingkat yang dipakai, dan
  bruto sebagai snapshot agar histori tidak berubah saat master diperbarui.
- Koreksi transaksi Produksi bersifat append-only dan dapat diterapkan langsung
  oleh pengguna dengan permission `production.correct` atau `SUPER_ADMIN`, tanpa
  approval. Koreksi mendukung pekerjaan, kuantitas, brand, berat dan defect;
  setoran tunggal juga dapat mengganti karyawan yang eligible. Transaksi sumber
  menjadi `VOID`; transaksi pengganti mempertahankan site, tanggal dan waktu awal,
  dengan Attendance/penempatan mengikuti pekerja pengganti jika berubah, sedangkan
  revision menyimpan snapshot before/after serta alasan. Void tanpa pengganti
  juga wajib dicatat sebagai revision.
- Koreksi dan void Produksi diblokir ketika transaksi sudah dikunci atau masuk
  snapshot Payroll, berada pada periode `CALCULATED`, `APPROVED`, atau `CLOSED`,
  maupun ketika run Payroll terkait sedang berjalan. Payroll `CLOSED` tidak
  dapat dibuka dari modul Produksi.
- Rekap Produksi bersifat live dan read-only sampai transaksi disnapshot ke
  Payroll. Rekap hanya menghitung transaksi `POSTED`; transaksi `VOID` tidak
  dihitung dan transaksi pengganti hasil koreksi dihitung sebagai fakta baru.
  Kuantitas wajib diagregasi per satuan dan tidak boleh menjumlahkan `PCS`,
  `KG`, `BOX`, atau satuan berbeda menjadi satu total. Nilai bruto boleh
  dijumlahkan lintas pekerjaan karena seluruh transaksi memakai mata uang IDR.
- Baris utama Rekap Produksi dibentuk per karyawan dan site. Identitas
  penempatan dibaca dari histori employment efektif pada tanggal transaksi,
  sedangkan kelompok kerja mengikuti snapshot `production_transactions`.
  Status Payroll pada rekap berarti belum, sebagian, atau seluruh transaksi
  sudah disnapshot; status tersebut tidak menyatakan gaji sudah dibayar.
- Payroll draft/simulasi dapat dihitung ulang. Payroll yang sudah closing bersifat immutable
  dalam workflow normal. `SUPER_ADMIN` memiliki aksi darurat **Reset & hapus
  periode** untuk mengulang proses dari awal pada status apa pun, selama tidak
  ada run `PROCESSING`. Aksi ini menghapus periode beserta seluruh snapshot,
  hasil, approval, workflow, dan output turunannya; melepas lock Produksi serta
  settlement BPJS terkait; mempertahankan fakta Attendance, Produksi, dan master;
  serta wajib meminta konfirmasi nomor periode, alasan, dan menulis Audit Trail.
- Koreksi setelah payroll closing tidak termasuk scope saat ini.
- Implementasi Payroll pertama hanya untuk `PIECE_RATE/WEEKLY`. Perluasan
  berikutnya mencakup `TIME_BASED/WEEKLY` untuk HARIAN/TRAINING dan
  `TIME_BASED/MONTHLY` untuk BULANAN dengan policy current-state yang
  disnapshot pada periode serta run.
- Periode Payroll `PIECE_RATE` dibuat fleksibel per site dengan rentang maksimal
  31 hari dan tidak boleh overlap dengan periode non-cancelled pada site serta
  basis Payroll yang sama.
- Nilai produksi Payroll merupakan penjumlahan snapshot
  `production_transactions.gross_amount` berstatus `POSTED`; Payroll tidak
  menghitung ulang kuantitas menggunakan tarif master terbaru.
- Potongan Kuantitas Standar hanya berlaku untuk pekerjaan dengan kode stabil
  `BORONGAN-LINTING`. Kebijakan bersifat opsional dan dicari berdasarkan site,
  pekerjaan, serta tanggal setoran, tanpa mensyaratkan Bagian Produksi karyawan.
  Karyawan bagian SLOP atau bagian lain yang menyetor Linting tetap dikenai
  kebijakan Linting site tersebut. Jika tidak
  ada kebijakan, transaksi tetap berjalan dengan snapshot 0%, kuantitas
  dipotong 0, dan kuantitas dibayar sama dengan hasil setor.
- Potongan Linting dihitung `HALF_UP` satu kali atas kuantitas kumulatif harian
  sesuai presisi satuan, lalu dialokasikan deterministik mengikuti urutan
  transaksi. Tarif progresif dan `gross_amount` menggunakan kuantitas dibayar;
  `quantity` tetap menyimpan hasil setor asli. Policy aktif yang overlap adalah
  kesalahan konfigurasi dan wajib ditolak.
- Produksi dan Payroll menyimpan snapshot Bagian Produksi, policy, persentase,
  kuantitas dipotong, dan kuantitas dibayar. Perubahan policy tidak menghitung
  ulang transaksi lama atau Payroll yang sudah disnapshot/dikunci.
  Dalam grup harian karyawan, site, dan pekerjaan yang sama, setoran berikutnya
  serta koreksi memakai kebijakan yang tersimpan pada setoran pertama, termasuk
  snapshot 0%. Koreksi dan void tetap menyusun ulang alokasi pembulatan dan tarif
  berdasarkan kuantitas yang tersisa, tanpa mengganti kebijakan harian tersebut.
  Baris yang kuantitas dibayarnya menjadi 0 karena pembulatan tetap dicatat
  dengan upah 0; jumlah hasil setor dan total harian tetap direkonsiliasi.
- Populasi Payroll mengikuti fakta historis dalam periode. Karyawan yang sudah
  resign tetap dibayar bila memiliki transaksi Produksi eligible, sedangkan
  karyawan tanpa transaksi hanya disertakan bila mempunyai bonus atau
  adjustment manual pada periode tersebut.
- Attendance pada Payroll Borongan berfungsi sebagai readiness dan snapshot
  informasi, bukan pengali otomatis upah. Alpha, keterlambatan, dan pulang awal
  hanya memengaruhi nominal melalui komponen potongan eksplisit yang dapat
  diaudit.
- Hanya `BORONGAN` yang mengikuti Payroll `PIECE_RATE`. `TRAINING` tetap boleh
  memiliki assignment dan transaksi Produksi untuk monitoring, tetapi dibayar
  melalui tarif harian dan hanya Attendance final `PRESENT` yang menjadi hari
  bayar.
- Periode `TIME_BASED/WEEKLY` selalu Senin-Minggu dan boleh melintasi bulan.
  Periode `TIME_BASED/MONTHLY` mengikuti policy cutoff; default awal adalah
  `LAST_DAY` sehingga periodenya tanggal 1 sampai akhir bulan.
- Periode mingguan `HARIAN` dan `TRAINING` dibuat terpisah. Pembuatan periode
  memakai tanggal acuan, membaca tepat satu policy aktif, dan menyimpan
  snapshot policy secara atomik bersama periode Draft.
- Kehadiran final `PRESENT` pada hari nonkerja untuk HARIAN/TRAINING tetap
  dihitung sebagai satu hari bayar dan ditandai sebagai warning operasional.
- Preview kesiapan berbasis waktu tidak membuat run atau hasil finansial
  permanen. Policy, kontrak, master tarif/gaji aktif, Attendance, dan currency yang
  tidak lengkap tetap menjadi blocker walaupun ada komponen manual.
- Simulasi mingguan HARIAN/TRAINING menyertakan seluruh karyawan eligible,
  termasuk karyawan tanpa Attendance `PRESENT`; upah dasar karyawan tersebut
  bernilai nol. Nominal harian dijumlahkan per karyawan lalu dibulatkan satu
  kali menggunakan `HALF_UP` ke Rp1 sesuai policy snapshot.
- Snapshot waktu disimpan per karyawan dan tanggal eligible. Hari nonkerja
  hanya dibayar apabila Attendance final benar-benar `PRESENT` dan wajib
  ditandai sebagai perhatian untuk pengguna.
- Pada simulasi mingguan HARIAN/TRAINING hanya komponen manual periode yang
  diterapkan. Komponen berulang diblokir sampai aturan frekuensi dan proratanya
  ditetapkan.
- Produksi karyawan TRAINING hanya menjadi informasi monitoring kuantitas per
  pekerjaan dan satuan. Nilai bruto Produksi tidak boleh menambah upah dasar,
  gross, maupun neto Payroll berbasis waktu.
- Run `TIME_BASED` memakai workflow resmi yang sama dengan `PIECE_RATE` setelah
  lolos pemeriksaan integritas snapshot sesuai skemanya. Submit, approval,
  closing, export, dan slip tidak boleh melewati blocker readiness, perubahan
  sumber, neto negatif, atau current run yang stale. Rekening tidak lengkap
  hanya peringatan; kolom kosong pada Daftar Pembayaran diberi tanda `-`.
- Closing mengesahkan hasil Payroll dan membuat current run menjadi `FINAL`,
  tetapi tidak menyatakan gaji sudah ditransfer atau diterima karyawan.
- Policy Payroll wajib tersedia satu baris aktif per site dan jenis karyawan,
  tervalidasi, dan disnapshot saat periode dibuat. Perubahan master berlaku
  langsung untuk proses berikutnya; periode yang sudah dihitung tetap memakai
  snapshot miliknya.
- Tarif harian dan gaji pokok menyimpan satu kondisi terkini per karyawan tanpa
  tanggal efektif. Join/resign tetap diprorata memakai histori employment dan
  hari kalender eligible.
- Alpha dan Izin karyawan BULANAN dicatat sebagai potongan eksplisit dengan
  rumus default `gaji pokok / jumlah hari kerja terjadwal dalam periode x
jumlah hari Alpha/Izin`. Kalkulasi dibulatkan `HALF_UP` ke Rp1 per komponen
  karyawan.
- Pembagi potongan BULANAN memakai seluruh hari kerja terjadwal dalam periode,
  bukan hanya hari setelah join atau sebelum resign. Jadwal mengikuti histori
  shift; hari libur resmi/site dikeluarkan, sedangkan `WORKDAY_OVERRIDE`
  dimasukkan walaupun jatuh pada hari yang biasanya libur. Pembilang Alpha dan
  Izin tetap hanya memakai tanggal eligible karyawan.
- `SICK`, `LEAVE`, hari libur, dan hari nonkerja tidak membentuk potongan
  otomatis BULANAN. Alpha dan Izin disnapshot sebagai dua komponen sistem
  terpisah agar formula dan pembulatannya dapat diaudit.
- Policy Payroll tahap awal hanya dapat dikelola `SUPER_ADMIN`.
  `PAYROLL_FINANCE` hanya melihat policy sesuai akses site; pembatasan ini
  wajib ditegakkan API.
- Bonus, tunjangan, penalti, pinjaman, dan potongan lain dikelola sebagai
  komponen eksplisit per periode. Pajak belum dihitung otomatis.
- UMK berarti Upah Minimum Kabupaten/Kota dan dikelola per site serta tahun
  kalender. Dalam satu site hanya boleh ada satu master UMK untuk satu tahun.
- Koreksi, pembatalan, dan aktivasi ulang UMK wajib beralasan, idempotent,
  tercatat dalam revision log serta audit trail, dan tidak menghapus histori.
- Pada tahap pertama, kalkulasi BPJS hanya berlaku untuk Payroll `BORONGAN`.
  Hasil Produksi tetap menjadi dasar pendapatan; UMK site pada tahun bulan
  iuran hanya menjadi dasar nominal BPJS.
- BPJS hanya dipotong ketika pembuat periode mengaktifkan **Potong BPJS** dan
  memilih **Bulan Iuran**. Periode boleh mingguan atau lintas bulan, tetapi
  setiap karyawan hanya boleh memiliki satu settlement pada bulan iuran yang
  sama. Potongan tidak dibagi ke beberapa periode.
- Kebijakan global BPJS menyediakan delapan switch default: Kesehatan
  perusahaan/karyawan, JHT perusahaan/karyawan, JKK perusahaan, JKM
  perusahaan, serta JP perusahaan/karyawan.
- Kepesertaan BPJS karyawan memakai mode `GLOBAL` atau `CUSTOM`. Mode `GLOBAL`
  mengikuti delapan switch kebijakan tahun Payroll. Mode `CUSTOM` menjadi
  keputusan akhir per porsi dan dapat mengaktifkan porsi yang globalnya mati
  maupun menonaktifkan porsi yang globalnya aktif. Persentase tetap global.
  Nomor peserta yang belum lengkap menjadi peringatan, bukan blocker kalkulasi.
- Kepesertaan memakai model current state: nilai terakhir yang disimpan langsung
  berlaku dan digunakan oleh run Payroll berikutnya. Perubahan tidak membentuk
  jadwal versi baru, tetapi tetap dicatat pada revision log serta audit trail.
- Import Excel kepesertaan BPJS mengelola mode serta delapan switch porsi
  karyawan `BORONGAN`, wajib divalidasi terhadap cakupan site pengguna, dan bersifat
  atomik: satu baris tidak valid membatalkan seluruh batch. Nomor peserta BPJS
  tetap dikelola melalui Master Karyawan.
- Persentase Kesehatan, JHT, JKK, JKM, dan JP dikelola dalam satu kebijakan
  global per tahun. Seluruh porsi perusahaan dan karyawan memakai switch
  terpisah; default JP perusahaan nonaktif dan JP karyawan aktif.
- Potongan bagian karyawan dibulatkan ke Rp1.000 terdekat per program. Bagian
  perusahaan dicatat terpisah sebagai biaya perusahaan dan tidak mengurangi
  bruto maupun neto karyawan.
- Kalkulasi wajib menyimpan sumber policy, UMK site, kepesertaan, tarif, dan
  nominal sebagai snapshot agar perubahan master tidak mengubah run Payroll
  lama.
- Jika total potongan melebihi pendapatan, approval dan closing diblokir sampai
  komponen diperbaiki; sistem tidak boleh diam-diam membulatkan net pay menjadi
  nol.
- Simulasi Payroll tetap menyimpan dan menampilkan nilai neto negatif agar
  sumber masalah dapat diperiksa. Run simulasi boleh selesai, tetapi hasil
  tersebut tidak boleh diajukan atau ditutup sebelum komponennya diperbaiki.
- Komponen Payroll `FIXED` yang efektif pada minimal satu hari dalam periode
  `PIECE_RATE` diterapkan penuh satu kali tanpa prorata. Penyesuaian khusus
  dilakukan melalui komponen manual per periode.
- Dalam satu periode, satu karyawan hanya boleh memiliki satu komponen manual
  aktif untuk jenis komponen yang sama. Koreksi atau pembatalan wajib beralasan,
  tercatat dalam audit, dan tidak mengubah snapshot run yang sudah selesai.
- Simulasi hanya dapat dimulai ketika readiness tidak `BLOCKED`. Status
  `ATTENTION` tetap dapat dihitung setelah pengguna meninjau peringatannya.
- Kalkulasi Payroll wajib idempotent dan mempertahankan histori run. Hitung
  ulang membuat run baru, sedangkan kegagalan tidak boleh meninggalkan snapshot
  atau lock sumber dan tidak boleh mengganti run sukses sebelumnya.
- Nominal Payroll disimpan dengan presisi dua desimal. Tampilan tidak perlu
  menunjukkan pecahan nol, tetapi pecahan yang benar-benar ada tidak boleh
  dibuang.
- Workflow periode adalah `DRAFT -> CALCULATED -> APPROVED -> CLOSED`.
  `CANCELLED` hanya boleh dari `DRAFT`; hitung ulang hanya boleh pada
  `CALCULATED` yang belum memiliki approval pending/approved dan menghasilkan
  run baru tanpa menghapus histori run sebelumnya.
- Approval wajib menunjuk run perhitungan tertentu. Pembuat run tidak boleh
  menyetujui run miliknya sendiri, kecuali `SUPER_ADMIN` untuk recovery yang
  tetap dicatat pada audit trail.
- Pengajuan approval hanya boleh memakai current run `COMPLETED` yang masih
  konsisten dengan snapshot dan sumbernya. Periode tetap `CALCULATED` selama
  pengajuan menunggu keputusan. Readiness `ATTENTION` boleh diajukan, tetapi
  readiness `BLOCKED`, neto negatif, hasil kosong, atau total tidak konsisten
  memblokir pengajuan, approval, dan closing. Rekening snapshot yang belum
  lengkap hanya menjadi warning karena tidak memengaruhi hak dan nominal
  Payroll; kondisi tersebut tidak memblokir submit, approval, maupun closing.
- Approval awal hanya satu tingkat oleh Direksi. Pengguna selain `SUPER_ADMIN`
  tidak boleh menyetujui run yang dibuat atau diajukannya sendiri.
  `SUPER_ADMIN` boleh menghitung, mengajukan, self-approve, menolak, menarik,
  dan menutup Payroll lintas site; self-approval wajib ditandai sebagai override
  pada audit trail.
- Pengajuan `PENDING` dapat ditarik dengan alasan, sedangkan penolakan juga wajib
  beralasan. Run yang ditolak atau ditarik tidak boleh diajukan ulang; pengguna
  wajib menghitung ulang dan mengajukan run baru agar histori tetap immutable.
- Closing hanya dapat dilakukan terhadap current run yang sudah disetujui dan
  secara atomik mengubah periode menjadi `CLOSED` serta run menjadi `FINAL`.
  Payroll `CLOSED` tidak dapat dibuka kembali dan tidak berarti pembayaran atau
  transfer dana sudah dilakukan.
- Slip resmi hanya bersumber dari Payroll `CLOSED`. Hasil `CALCULATED` hanya
  boleh dipratinjau dengan penanda Simulasi; status `CLOSED` tidak menyatakan
  pembayaran atau transfer sudah dilakukan.
- Riwayat Payroll mempertahankan seluruh run. Perbandingan hanya boleh dilakukan
  terhadap tepat dua run `COMPLETED` dalam periode yang sama dan seluruh angka
  harus berasal dari snapshot masing-masing run.
- Rekap Payroll selalu menyamarkan rekening. Rekening lengkap hanya boleh ada
  pada Daftar Pembayaran dari current run `FINAL` pada periode `CLOSED`, untuk
  Payroll Finance sesuai akses site dan `SUPER_ADMIN` lintas site. Daftar
  Pembayaran tetap dapat diekspor saat snapshot nama bank, nomor rekening,
  atau nama pemilik rekening belum lengkap. Kolom yang kosong diberi tanda
  `-` dan wajib diperiksa sebelum transfer.
- Lembar serah terima upah Borongan memakai run `COMPLETED` pada
  periode `CALCULATED`, `APPROVED`, atau `CLOSED`. Pratinjau, cetak, dan Excel
  tidak bergantung pada kelengkapan rekening. Jenis bagian produksi dan modul
  mengikuti penempatan karyawan dalam periode; nama mandor dipilih dari
  pengaturan sistem. Pilihan mandor, bagian produksi, modul, dan tanggal
  serah terima berlaku untuk satu penerbitan saja, tidak mengubah hasil Payroll.
  Pratinjau dan Excel boleh mencakup semua Bagian Produksi dan Modul tanpa
  mandor; cetak mewajibkan satu Bagian Produksi, satu Modul, dan mandor.
  Run historis diberi penanda bukan hasil aktif. Sebelum `CLOSED`, dokumen ditandai belum disahkan; penerbitan tidak membuktikan
  pembayaran telah terjadi.
- Ringkasan produksi harian pada Riwayat Payroll hanya membaca snapshot run
  Borongan `COMPLETED`. Baris tanggal menjumlahkan kuantitas dan upah serta
  menghitung karyawan unik pada tanggal tersebut. Grand Total karyawan adalah
  akumulasi karyawan-hari, sama seperti hasil pivot per tanggal, bukan jumlah
  karyawan unik sepanjang periode. Filter Bagian Produksi boleh `Semua`.
- Pengguna `payroll.view` boleh melihat preview slip dengan rekening
  disamarkan. Cetak individual dan massal hanya untuk pengguna berizin
  `payroll.print`; Direksi tidak mendapat akses cetak massal secara default.
- Identitas perusahaan pada slip resmi disnapshot saat closing. Nama dan alamat
  wajib tersedia, logo opsional, sedangkan snapshot periode lama harus ditandai
  sebagai backfill legacy dan tidak boleh diklaim sebagai profil historis asli.
- Export dan penerbitan data cetak wajib idempotent dan tercatat pada audit.
  Sistem tidak menyimpan binary PDF pada fase awal dan catatan penerbitan tidak
  berarti kertas sudah dicetak atau pembayaran telah dilakukan.
- Semua aksi penting dan koreksi harus dapat ditelusuri melalui audit trail.
- Exception Produksi wajib memakai preview lalu apply, alasan, idempotency,
  audit trail, pembatasan site, dan guard Payroll.
- Setoran susulan tidak boleh bertanggal masa depan dan tetap wajib mempunyai
  Attendance Hadir serta scan Masuk sukses atau koreksi jam Masuk yang sudah
  disetujui dan diterapkan pada tanggal tersebut.
- Snapshot Produksi tidak pernah di-reprice. Koreksi membuat transaksi
  pengganti; perubahan nilai setelah snapshot ditangani sebagai adjustment
  Payroll.
- Assignment pekerjaan mengikuti timeline employment. Perubahan employment
  menutup atau membatalkan assignment yang tidak lagi eligible.
- Identitas global perusahaan bersumber dari pengaturan `company.profile`. Nama
  dan alamat pada pengaturan Kontrak mengikuti profil tersebut, sedangkan nama
  serta jabatan direktur tetap menjadi konfigurasi pihak penandatangan PKWT.
  Snapshot kontrak yang sudah dibuat tidak berubah ketika profil diperbarui.
- Pengaturan Attendance tidak menduplikasi Master Shift, Perangkat, dan Kalender
  Kerja. Tanggal go-live, timezone efektif, dan grace finalisasi ditampilkan
  sebagai kebijakan read-only selama source engine-nya masih environment atau
  kebijakan tetap; toggle hanya boleh ditampilkan setelah benar-benar dipakai
  oleh engine operasional.
- Halaman User & Hak Akses hanya dapat dibuka dan digunakan oleh `SUPER_ADMIN`.
  Pembatasan wajib berlaku pada menu, halaman, dan API; menyembunyikan menu saja
  tidak dianggap cukup.
- Setiap akun wajib memiliki minimal satu role aktif. Role operasional selain
  `SUPER_ADMIN` dan `DIRECTOR` wajib memiliki minimal satu akses site, dan site
  utama wajib termasuk di dalam daftar akses site akun tersebut.
- Identitas role bawaan sistem, seperti kode dan nama role, tidak dapat diubah
  dari halaman User & Hak Akses. Hak akses `SUPER_ADMIN` selalu penuh dan tidak
  dapat dikurangi, sedangkan permission role sistem lainnya dapat disesuaikan
  oleh `SUPER_ADMIN` serta wajib tercatat pada audit trail.
- `SUPER_ADMIN` tidak boleh menonaktifkan, mengunci, atau mencabut role
  `SUPER_ADMIN` dari akun yang sedang digunakannya. Sistem juga wajib menjaga
  agar selalu tersedia minimal satu akun `SUPER_ADMIN` aktif.
- Pembuatan akun dan reset kata sandi oleh administrator memakai kata sandi
  sementara. Seluruh sesi lama akun tujuan dicabut dan pengguna wajib mengganti
  kata sandi tersebut melalui Profil Saya sebelum memakai modul lain. Kata
  sandi asli maupun hash kata sandi tidak boleh disimpan dalam audit trail.
- Perubahan status, role, akses site, dan permission mencabut sesi yang sudah
  tidak layak memakai akses lama. Jika `SUPER_ADMIN` mengubah akses akunnya
  sendiri tanpa melanggar aturan pengaman, sesi yang sedang dipakai tetap
  dipertahankan agar proses tidak terputus, sedangkan sesi lainnya dicabut.
- Audit Trail hanya dapat dilihat oleh pengguna dengan permission `audit.view`.
  `SUPER_ADMIN` dapat melihat catatan lintas site dan catatan sistem yang tidak
  terikat site. Pengguna lain yang diberi permission tersebut hanya dapat
  melihat catatan pada site yang termasuk aksesnya; catatan global tanpa site
  tidak boleh ditampilkan.
- Audit Trail bersifat baca saja dan diurutkan dari aktivitas terbaru. Respons
  daftar maupun detail memakai UID publik serta tidak boleh mengekspos ID
  internal. Kata sandi, hash, token, cookie, secret, credential, API key, dan
  data sesi wajib disamarkan secara rekursif sebelum dikirim oleh API.
- Filter atau pencarian Audit Trail tidak boleh mengubah maupun membuat catatan
  baru. Catatan yang berada di luar cakupan site pengguna harus diperlakukan
  sebagai tidak ditemukan, termasuk ketika UID catatan diminta langsung.
- Pusat Laporan hanya dapat dibuka oleh pengguna dengan permission
  `reports.view`. Setiap laporan tetap wajib memeriksa permission modul sumber;
  Laporan Karyawan membutuhkan `employees.view` dan Laporan Attendance
  membutuhkan `attendance.view`.
- Cakupan site pada laporan wajib dibatasi oleh `user_site_access` di API.
  Menyembunyikan pilihan site pada tampilan tidak dianggap sebagai pengamanan.
- Laporan Karyawan per tanggal menggunakan histori employment yang efektif pada
  tanggal pilihan. Site, jenis, status, jabatan, serta bagian produksi saat ini
  tidak boleh dipakai untuk menggantikan kondisi historis tersebut.
- Laporan Attendance menggunakan proyeksi dan aturan yang sama dengan Rekap
  Attendance. Laporan hanya berstatus `Resmi` bila seluruh kombinasi site dan
  tanggal dalam periode telah memenuhi syarat finalisasi; selain itu harus
  ditampilkan sebagai `Sementara` beserta alasan ketidaklengkapannya.
- Laporan Cuti, Sakit & Izin membutuhkan `reports.view` dan `attendance.view`.
  Periode pilihan maksimal 366 hari dan memuat pengajuan yang rentang
  tanggalnya bersinggungan dengan periode pilihan. Site mengikuti site pada
  pengajuan, sedangkan jenis karyawan dan bagian produksi mengikuti tepat satu
  histori kerja yang efektif pada tanggal mulai pengajuan. Histori yang hilang
  atau tumpang-tindih harus ditandai untuk diperiksa dan tidak boleh
  menggandakan baris pengajuan.
- Laporan Cuti, Sakit & Izin hanya menampilkan status alur dan ringkasan hasil
  penerapan per hari. Alasan pengajuan, catatan pemeriksaan, catatan detail,
  serta metadata atau berkas lampiran tidak boleh dikirim oleh API maupun
  dimasukkan ke Excel karena dapat memuat informasi pribadi atau kesehatan.
  Ekspor membutuhkan `attendance.export`, memakai filter dan cakupan site yang
  sama dengan hasil layar, serta dicatat pada audit trail per site.
- Laporan Koreksi Attendance membutuhkan `reports.view` dan `attendance.view`.
  Periode pilihan maksimal 366 hari berdasarkan tanggal kerja pada record
  Attendance, bukan tanggal pengajuan koreksi. Setiap pengajuan koreksi hanya
  boleh muncul satu kali. Site mengikuti record Attendance, sedangkan jenis
  karyawan dan bagian produksi mengikuti histori kerja yang efektif pada
  tanggal kerja. Histori yang hilang, berbeda site, atau tumpang-tindih harus
  ditandai untuk diperiksa dan tidak boleh menggandakan baris koreksi.
- Laporan Koreksi Attendance menampilkan nilai sebelum dan sesudah, status
  pemeriksaan, pengaju, pemeriksa, dan waktu penerapan. Alasan koreksi serta
  catatan pemeriksaan tidak boleh dikirim oleh API maupun dimasukkan ke Excel
  karena dapat memuat informasi pribadi. Ekspor membutuhkan
  `attendance.export`, memakai filter dan cakupan site yang sama dengan hasil
  layar, serta dicatat pada audit trail per site dengan checksum berkas.
- Laporan Produksi Borongan membutuhkan `reports.view` dan `production.view`,
  serta wajib memakai proyeksi resmi Rekap Produksi. Laporan bersifat live,
  hanya menghitung transaksi `POSTED`, dan periode pilihan maksimal 31 hari.
  Kuantitas tetap dipisahkan per satuan, sedangkan nilai bruto boleh
  dijumlahkan lintas pekerjaan karena menggunakan IDR.
- Identitas penempatan pada Laporan Produksi mengikuti histori kerja yang
  efektif pada tanggal transaksi. Kelompok kerja mengikuti snapshot transaksi,
  sehingga mutasi atau perubahan kelompok setelah setoran tidak mengubah fakta
  laporan lama.
- Laporan Payroll Final membutuhkan `reports.view` dan `payroll.view`. Laporan
  hanya memuat periode `CLOSED` beserta current run `FINAL` yang berstatus
  `COMPLETED`; run simulasi, run lama, dan periode yang belum ditutup tidak
  boleh dicampurkan sebagai hasil resmi. Rentang tanggal akhir periode yang
  dipilih maksimal 366 hari.
- Identitas, penempatan, skema, dan nominal Laporan Payroll Final wajib memakai
  snapshot `payroll_employee_results` pada current run tersebut. Laporan tidak
  boleh menghitung ulang nominal dari master terbaru, tidak boleh menampilkan
  ID internal, dan nomor rekening hanya boleh ditampilkan sebagai nama bank
  beserta empat digit terakhir. Status `CLOSED` tetap tidak menyatakan gaji
  sudah dibayar atau diterima karyawan.
- Ekspor Laporan Payroll Final membutuhkan `payroll.export`, memakai filter dan
  cakupan site yang sama dengan hasil di layar, mempertahankan penyamaran nomor
  rekening, serta dicatat pada audit trail per site yang tercakup.
- Laporan umum tidak boleh memuat NIK, nomor rekening, rincian gaji, atau data
  pribadi sensitif lain yang tidak diperlukan untuk tujuan laporan.
- Laporan Kontrak membutuhkan `reports.view` dan `employees.view`. Site kontrak
  diambil dari snapshot kontrak; bila snapshot lama belum dapat dikenali, sistem
  boleh memakai histori kerja yang efektif pada tanggal mulai kontrak. Site
  karyawan saat ini tidak boleh menggantikan kedua sumber historis tersebut.
- Status kontrak pada Laporan Kontrak harus mengikuti riwayat status yang sudah
  berlaku sampai tanggal acuan. Kontrak lama yang tidak mempunyai riwayat yang
  dapat dipastikan harus ditandai `Belum dapat ditentukan`, bukan ditebak dari
  status kontrak saat ini.
- Laporan Mutasi Karyawan membutuhkan `reports.view` dan `employees.view`.
  Periode pilihan maksimal 366 hari dan selalu memakai tanggal efektif
  perubahan, bukan tanggal data dicatat atau diproses.
- Mutasi yang sudah berlaku bersumber dari `employee_employment_histories`
  selain histori awal. Mutasi terjadwal, gagal, atau dibatalkan bersumber dari
  `scheduled_employee_mutations`; jadwal berstatus `APPLIED` tidak ditampilkan
  lagi karena hasilnya sudah menjadi histori kerja dan akan menyebabkan data
  ganda.
- Mutasi Site bertanggal lampau boleh disisipkan sebelum histori
  `STATUS_CHANGE` yang lebih baru jika tidak ada Attendance, Produksi, Payroll,
  BPJS, assignment lanjutan beda site, atau perubahan penempatan lain yang
  terdampak. Penempatan tujuan diteruskan ke histori `STATUS_CHANGE` berikutnya,
  sedangkan status kerja, tanggal efektif, alasan, dan jejak lifecycle tetap
  dipertahankan. Kondisi ambigu wajib diblokir dan tidak boleh dirapikan dengan
  menghapus histori status.
- Kondisi sebelum mutasi wajib memakai histori kerja sebelumnya atau histori
  dasar jadwal, sedangkan kondisi sesudah memakai histori atau target jadwal.
  Data current pada tabel karyawan tidak boleh menggantikan kedua sumber
  historis tersebut. Cakupan akses laporan mengikuti site tujuan mutasi.
- Status `STATUS_CHANGE` pada Laporan Mutasi hanya menunjukkan riwayat status
  yang tercatat sebagai baris histori tersendiri; angka tersebut tidak boleh
  dianggap sebagai seluruh perubahan status karyawan.
- Ekspor Excel Laporan Karyawan dan Laporan Kontrak wajib memakai filter serta
  cakupan site yang sama dengan hasil di layar. Ekspor Attendance membutuhkan
  permission `attendance.export`. Data yang belum memenuhi syarat finalisasi
  tetap dapat diunduh apa adanya, tetapi wajib ditandai sebagai `DRAFT` dan
  tidak boleh digunakan sebagai laporan resmi.
- Ekspor Laporan Produksi memakai ekspor resmi Rekap Produksi, membutuhkan
  `production.export`, mengikuti filter dan cakupan site yang sama dengan hasil
  di layar, serta mempertahankan riwayat koreksi dan void untuk keperluan audit.
- Ekspor Laporan Mutasi wajib memakai filter dan cakupan site yang sama dengan
  hasil di layar serta menampilkan kondisi sebelum dan sesudah dengan bahasa
  yang mudah dipahami pengguna.
- Laporan Perubahan Jumlah Karyawan membutuhkan `reports.view` dan
  `employees.view`. Periode pilihan maksimal 366 hari. Jumlah aktif awal
  memakai kondisi sehari sebelum tanggal mulai, sedangkan jumlah aktif akhir
  memakai kondisi pada tanggal akhir. Hanya karyawan dengan tepat satu histori
  kerja efektif berstatus Aktif yang dihitung; histori yang hilang atau
  tumpang-tindih wajib ditandai dan tidak boleh masuk ke jumlah aktif.
- Karyawan masuk hanya berasal dari histori awal berstatus Aktif. Perpindahan
  site dihitung sebagai Mutasi Keluar pada site asal dan Mutasi Masuk pada site
  tujuan, sehingga tidak dihitung sebagai karyawan baru. Resign dipisahkan dari
  perubahan status lainnya. Filter site pada detail mengikuti site tempat
  perubahan tersebut dihitung.
- Laporan Perubahan Jumlah Karyawan hanya memakai histori kerja yang sudah
  berlaku. Perubahan yang masih terjadwal, gagal, atau dibatalkan tidak boleh
  masuk sebelum benar-benar menghasilkan histori kerja. Jumlah aktif mengikuti
  filter site, jenis karyawan, dan bagian produksi; filter pencarian dan jenis
  perubahan hanya menyaring rincian perubahannya.
- Ekspor Laporan Perubahan Jumlah Karyawan wajib memakai filter dan cakupan
  site yang sama dengan hasil layar, tidak memuat alasan atau catatan pribadi,
  serta dicatat pada audit trail per site dengan checksum berkas.
- Laporan Masa Kerja & Turnover membutuhkan `reports.view` dan
  `employees.view`. Masa kerja memakai `join_date` sebagai tanggal mulai dan
  dihitung sampai tanggal akhir periode untuk karyawan yang masih Aktif, atau
  sampai tanggal resign untuk karyawan yang keluar dalam periode.
- Jumlah aktif awal memakai kondisi sehari sebelum tanggal mulai dan jumlah
  aktif akhir memakai kondisi pada tanggal akhir. Hanya karyawan dengan tepat
  satu histori kerja efektif berstatus Aktif yang dihitung. Histori yang hilang
  atau tumpang-tindih wajib ditandai dan dikeluarkan dari jumlah aktif.
- Turnover hanya menghitung perubahan histori dari Aktif menjadi Resign yang
  sudah berlaku. Rumus turnover adalah jumlah kejadian resign dalam periode
  dibagi rata-rata jumlah karyawan aktif awal dan akhir, lalu dikali 100 persen.
  Nonaktif sementara, jadwal yang belum berlaku, jadwal gagal, dan jadwal
  dibatalkan tidak dihitung sebagai turnover.
- Site dan jenis karyawan pada kejadian resign mengikuti penempatan terakhir
  sebelum resign. Ekspor memuat lembar Masa Kerja Aktif dan Karyawan Resign,
  memakai filter serta cakupan site yang sama dengan layar, tidak memuat alasan
  resign atau catatan pribadi, dan dicatat pada audit trail per site.
- Setiap ekspor laporan wajib dicatat pada audit trail per site yang tercakup,
  disertai identitas permintaan dan checksum berkas. Berkas ekspor tidak boleh
  memuat data sensitif yang tidak ditampilkan pada laporan sumber.


## Role QC dan akses Modul Produksi

- Role QC berdiri sendiri, dengan hak tetap melihat, scan, koreksi dan void Produksi. Tidak boleh ekspor, hapus batch, import, input susulan, kelola master/tarif/penugasan, atau membuka Rekap Produksi.
- Akses QC merupakan irisan site dan Modul Produksi yang diberikan pada pengguna. Setiap site wajib memiliki minimal satu modul aktif terpilih; akses kosong ditolak. Pembatasan wajib diterapkan API dan UI, termasuk daftar, KPI, ringkasan scanner, detail dan preview.
- Transaksi menyimpan snapshot modul saat dibuat. Mutasi atau perubahan histori karyawan tidak mengubah cakupan transaksi lama. Koreksi pekerja sama mempertahankan snapshot sumber; pergantian pekerja memakai modul historis pekerja tujuan pada tanggal transaksi.
- Pasangan Linting-Batil dan transaksi koreksi terkait wajib seluruhnya dapat diakses QC. Jika hitung ulang grup harian menyentuh transaksi di luar akses QC, operasi ditolak untuk ditangani admin Produksi. Penguncian Payroll tetap berlaku.
- Perubahan akses membatalkan sesi pengguna. Backfill snapshot transaksi lama hanya dari satu histori ACTIVE yang pasti sesuai site/tanggal; data ambigu tetap NULL dan tersembunyi dari QC. Detail implementasi dan uji Owner: [QC_MODULE_ACCESS.md](QC_MODULE_ACCESS.md).


## Pembatasan upah dan koreksi Produksi (M1)

- Adjustment/potongan persen, Hasil Dibayar, jumlah potongan dalam PCS, tarif, rincian tarif bertingkat, bruto/upah dan dampak koreksi dalam Rupiah hanya tersedia untuk HR_OFFICER atau SUPER_ADMIN di seluruh UI/API Produksi. Role lain tetap dapat melihat kuantitas operasional sesuai permission dan scope, tetapi respons tidak mengandung field nominal, termasuk histori/replay/snapshot. Tarif dan ekspor bernominal dibatasi dengan role tersebut sekaligus permission yang sudah berlaku.
- Koreksi dan void transaksi sebelum hari ini hanya boleh dilakukan HR_OFFICER atau SUPER_ADMIN, termasuk preview dan replay. Hari ini mengikuti tanggal bisnis server Asia/Jakarta. Transaksi lama tetap dapat dibaca sesuai scope; permission koreksi, pasangan dan penguncian Payroll tetap wajib dipenuhi.
- Aturan ini tidak memberi permission tambahan otomatis, tidak mengubah perhitungan/snapshot/audit, tidak mengubah akses modul Payroll, dan tidak mengubah alur input susulan/import. Detail scope dan skenario uji: [PRODUCTION_ACCESS_M1.md](PRODUCTION_ACCESS_M1.md).


## Ringkasan Produksi harian (M2)

- Ringkasan harian membutuhkan production.view tanpa token perangkat. Tanggal default mengikuti server Asia/Jakarta; hanya HR_OFFICER/SUPER_ADMIN boleh memilih tanggal selain hari ini. Pembatasan tanggal ini khusus API Ringkasan, tidak mempersempit filter pembacaan transaksi lama.
- Tab pekerjaan, ringkasan, daftar karyawan dan rincian hanya memakai transaksi POSTED dengan scope site serta snapshot modul QC yang sama. VOID dikecualikan; kuantitas dipisahkan per satuan dan per pekerjaan (Linting/Batil tidak dijumlah sebagai batang fisik).
- Baris ringkasan per karyawan/site/pekerjaan/satuan. Total berasal dari agregasi database sebelum pagination. Jumlah defect adalah kejadian defect, bukan jumlah batang rusak unik; join detail defect tidak boleh menggandakan kuantitas/setoran/upah.
- Nilai nominal mengikuti pembatasan M1. Ringkasan tidak mengedit hasil agregat; koreksi/void tetap melalui transaksi individual dan seluruh validasi lama. Kontrak dan rencana UI: [PRODUCTION_DAILY_SUMMARY.md](PRODUCTION_DAILY_SUMMARY.md).


### Koreksi QC Produksi (19 November 2026)

- Form Koreksi mendukung jumlah, brand, berat dan defect. Tanpa perubahan jumlah/pekerja/pekerjaan, koreksi tetap sah jika QC benar-benar berubah; seluruh perubahan memakai transaksi pengganti dan audit sebelum/sesudah.
- Selain HR_OFFICER/SUPER_ADMIN, tanggal koreksi/void harus tepat hari ini menurut Asia/Jakarta (bukan hari ini dan ke depan). Permission dan kunci Payroll tetap berlaku.
- QC yang tidak dikirim mempertahankan snapshot lama. Master nonaktif yang sudah dipakai boleh dipertahankan dengan snapshot asal; master baru wajib aktif dan brand sesuai site.
- Edit QC pasangan melalui anggota Linting; brand ikut diperbarui pada Batil dalam transaksi yang sama. Berat dan defect khusus Linting. Ganti pekerja/pekerjaan pasangan tetap melalui void dan scan ulang.
- Detail kontrak dan uji operasional: [Koreksi Transaksi Produksi](PRODUCTION_TRANSACTION_CORRECTION.md).


### Kategori Reguler/Premium dan Attendance Rate - M1

- Modul dan Brand memiliki kategori `REGULER`/`PREMIUM`; master baru default Reguler dengan histori hari ini WIB. Data lama tanpa pemetaan tetap NULL (Belum dipetakan) sampai pemetaan form/SQL Owner, tanpa asumsi dari nama master.
- Modul mengelompokkan roster/karyawan; Brand mengelompokkan hasil produksi. Satu modul diasumsikan satu kategori per hari.
- Histori kategori bertanggal menjaga pembacaan laporan lampau. Kategori dan tanggal efektif periode terakhir dapat dikoreksi termasuk hari sama/backdate, dengan audit sebelum/sesudah. Pergantian kategori setelah awal periode terakhir membuat periode baru; perubahan tanggal saja atau koreksi pada awal periode yang sama/lebih awal memperbarui periode terakhir dan menyesuaikan akhir periode sebelumnya H-1. Tanggal tidak boleh di masa depan atau menabrak awal periode sebelumnya. Koreksi dapat mengubah pengelompokan laporan pada periode terkait.
- Kategori tersimpan di master hanya keadaan sekarang; laporan lampau harus membaca histori kategori, bersama histori employment dan pekerjaan utama efektif.
- Fondasi M1 tidak mengubah data transaksi, Attendance, Payroll atau eligibility Training. M2 memperbaiki eligibility Training dan isolasi nominal Payroll; dashboard Attendance Rate dilanjutkan pada milestone berikutnya.
- Migrasi Owner, kontrak dan rencana milestone: [ATTENDANCE_RATE.md](ATTENDANCE_RATE.md).

### Produksi Training - Attendance Rate M2 (19 November 2026)

- Eligibility transaksi Produksi mengikuti jenis BORONGAN/TRAINING dan status yang mengizinkan Produksi pada histori employment ACTIVE efektif tanggal setoran. Training TIME_BASED tetap boleh mencatat hasil, dengan seluruh prasyarat attendance, penugasan, tarif, site/modul dan QC yang sama.
- Produksi yang terjadi saat jenis Training tidak boleh masuk detail nominal Payroll Borongan, termasuk bila karyawan menjadi Borongan di tengah periode. Scope diterapkan pada readiness, simulasi dan pemeriksaan approval menurut tanggal transaksi.
- Snapshot monitoring Payroll Training dan periode TIME_BASED Training yang sedang dihitung/sudah CALCULATED, APPROVED atau CLOSED memblokir perubahan sumber terkait. Kunci Payroll yang sudah berlaku tetap dipertahankan.
- Training tetap dibayar dari attendance dan tarif harian; nominal hasil Produksi merupakan informasi monitoring dan tidak menambah upah berbasis waktu. M2 tidak melakukan backfill/perubahan database. Detail dan uji Owner: [ATTENDANCE_RATE.md](ATTENDANCE_RATE.md).

### Arsip migrasi dan antrean operasional (23 November 2026)

- `LEGACY_UNKNOWN` adalah penanda arsip internal, bukan jenis operasional. Tidak masuk antrean onboarding/KPI penempatan/Perlu Kontrak; scan Attendance dan penugasan/import operasional menolak jenis ini walaupun statusnya salah menjadi Aktif. Kontrak aktif atau status Aktif pada jenis ini tetap menjadi konflik data.
- Arsip Training/Borongan dari import Klaten yang disetujui dikenali dari metadata sumber terverifikasi dan status asli nonaktif/resign. Selama masih nonaktif/resign tanpa kontrak selain CANCELLED, arsip tidak dianggap onboarding baru. Registrasi biasa dan karyawan aktif hasil import tetap diperiksa normal. Draft/jadwal masuk kembali untuk jenis operasional tetap terlihat.
- KPI Perlu Kontrak dan filter daftar kekurangan kontrak memakai populasi operasional yang sama. Total karyawan, nonaktif/resign dan seluruh histori tetap utuh. Bagian produksi wajib untuk kelengkapan penempatan Borongan/Training, bukan Harian/Bulanan.
- Konflik kontrak nyata tetap ditampilkan. Rekonsiliasi tidak mengaktifkan arsip nonaktif yang mempunyai kontrak aktif secara diam-diam; kondisi tersebut perlu ditinjau. Arsip tanpa kontrak tidak menimbulkan konflik onboarding kosong.
- Catatan operasional dapat diedit tanpa menghapus metadata asal import. API biasa tidak dapat membuat/mengganti penanda import melalui isian catatan. Eligibility transaksi dan laporan historis tetap mengikuti histori efektif tanggal, bukan pengecualian menyeluruh berdasarkan status sekarang.
- Rincian implementasi dan pemeriksaan: [LEGACY_ARCHIVE_OPERATIONAL_READINESS_PLAN.md](LEGACY_ARCHIVE_OPERATIONAL_READINESS_PLAN.md).

### Attendance Rate dan kapasitas harian - M3 (20 November 2026)

- API Attendance Rate khusus HR_OFFICER (permission Attendance dan Produksi serta scope site) atau SUPER_ADMIN. Satu site dan satu tanggal, default hari ini WIB; tanggal masa depan ditolak. Seluruh sumber dibaca konsisten dalam transaksi read-only.
- Denominator adalah roster historis Training/Borongan berstatus karyawan ACTIVE, termasuk hari libur; numerator orang berbeda dengan attendance PRESENT pada site/tanggal tersebut. Histori kerja overlap dikeluarkan dengan peringatan. Pekerjaan utama hanya dari satu assignment primary ACTIVE efektif; pekerja tanpa job/kategori valid tetap masuk total attendance jika employment tunggal.
- AVG = raw PCS POSTED pekerjaan utama minggu Senin-Minggu sebelumnya / person-days PRESENT kelompok historis tersebut, termasuk hadir tanpa setoran. AVG total memakai penjumlahan numerator/denominator. VOID, potongan dan payable quantity tidak ikut.
- Kategori memakai histori modul; brand yang diisi wajib memiliki histori kategori sesuai modul/site. Transaksi tanpa brand memakai histori modul. Histori hilang/ambigu atau konflik snapshot menandai data belum lengkap, bukan memakai master terkini sebagai fallback.
- Estimasi per kategori = hadir Training x AVG Training + hadir Borong x AVG Borong, dibagi 9.600 PCS/box Linting atau 800 PCS/box Packing, masing-masing memakai AVG pekerjaannya sendiri. Rumus sementara ini mengestimasi kapasitas, bukan hasil aktual atau upah.
- Sumber AVG tidak tersedia/incomplete mengembalikan null; kapasitas nol hanya jika memang tidak ada orang hadir yang perlu dihitung. Perhitungan presisi dibulatkan di batas respons, bukan dari AVG tampilan. Kontrak, peringatan dan panduan rekonsiliasi: [ATTENDANCE_RATE.md](ATTENDANCE_RATE.md).

### Resign / PHK Multiple (5 Desember 2026)

- Halaman Kontrak menyediakan batch maksimal 50 karyawan, satu kontrak terakhir per karyawan, dengan aksi/tanggal/alasan per baris dan preview wajib.
- Penyimpanan batch atomik dan memeriksa ulang seluruh baris. Tanggal hari ini mengikuti lifecycle individual; tanggal mendatang mengikuti jadwal perubahan status dan cron yang sudah ada. Kontrak EXPIRED hanya melalui penutupan hari ini bagi karyawan ACTIVE.
- Resign menghasilkan RESIGNED; PHK/terminasi menghasilkan INACTIVE. Jadwal mutasi/status terbuka harus diselesaikan terlebih dahulu. Hak akses employees.manage dan scope site tetap berlaku.
- Panduan operasional dan batasan: [BATCH_EMPLOYEE_EXIT.md](BATCH_EMPLOYEE_EXIT.md).

### Masuk kembali setelah Resign (6 Desember 2026)

- Aksi **Daftarkan Masuk Kembali** membuat record kepegawaian dan Employee ID baru, berstatus INACTIVE dengan histori INITIAL baru. Data lama tetap RESIGNED; Attendance, Produksi, Payroll, kontrak, penugasan, dan dokumen lama tidak dipindahkan.
- Identitas orang terhubung melalui `identity_uid` dan periode sebelumnya melalui `previous_employee_id`. NIK/email yang pernah diklaim hanya boleh digunakan oleh identitas yang sama; registrasi biasa, import, konversi rekrutmen, dan edit profil memakai registry yang sama.
- Hanya sumber RESIGNED bertanggal resign yang diketahui. Tanggal masuk baru wajib setelah seluruh tanggal resign sebelumnya. Seluruh periode sebelumnya harus RESIGNED, tanpa kontrak DRAFT/SCHEDULED/ACTIVE maupun jadwal mutasi/status terbuka. Satu periode lama hanya boleh mempunyai satu penerus; klik ganda atau permintaan bersamaan tidak boleh membuat dua penerus.
- Form menyalin identitas/kontak untuk diperiksa ulang; penempatan dan tanggal kerja baru ditentukan ulang. Penanda Pocokan default Tidak dan dapat diisi ulang. Aktivasi, kontrak, Shift, dan pekerjaan baru mengikuti onboarding biasa. Relasi antarperiode hanya terlihat sesuai izin dan scope site; endpoint membuat tetap memerlukan `employees.manage`.
- Periode yang terhubung masuk kembali tidak boleh dihapus permanen. Migration Owner `db/migrations/20261206_employee_rehire.sql` wajib dijalankan saat seluruh writer berhenti sebelum seluruh API baru dipasang; registry dibackfill dan diverifikasi sebelum unique NIK/email lama dilepas. SQL import/seed manual lama harus disesuaikan untuk registry sebelum digunakan lagi.

### Nama panggilan otomatis karyawan baru (7 Desember 2026)

- Registrasi, konversi pelamar, Masuk Kembali, dan import melalui aplikasi mengisi `nickname` otomatis dari nama lengkap. Nama lengkap tetap sesuai input/KTP. Isian nickname dari payload/template pembuatan tidak digunakan; HR tetap dapat mengubah nickname lewat edit existing.
- Pembeda nama dihitung per site asal/master saat dibuat, mengabaikan kapital dan spasi berlebih. Nama pertama tanpa suffix, berikutnya `[2]`, `[3]`, dst. Semua status termasuk resign/nonaktif dihitung. Nomor terbesar pada nama lengkap/nickname legacy ikut dicadangkan; duplikat tanpa nomor juga dihitung. Nomor tidak dirapatkan untuk mengisi celah.
- Tidak ada penomoran ulang saat edit, mutasi atau perbantuan. Data existing dan histori tidak dibersihkan otomatis. Nama/nomor tidak menentukan identitas orang atau relasi rehire.
- Alokasi di backend menggunakan kunci transaksi per site, termasuk antarbaris batch. Nama panggilan maksimum 100 karakter mengikuti schema; hasil terlalu panjang ditolak dengan pesan jelas, tidak dipotong diam-diam.
- Berlaku hanya pada writer aplikasi, bukan trigger database. SQL migrasi Owner Jepara/Semarang tetap menyimpan nama sumber apa adanya dan tidak menggunakan generator ini.
