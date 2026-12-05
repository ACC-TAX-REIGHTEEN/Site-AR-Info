# 📊 Site-AR-Info

**Site-AR-Info** adalah sistem otomatisasi pengolahan data **Accounts Receivable (AR)** dan **Riwayat Pelunasan** terintegrasi yang menggabungkan *pipeline* pemrosesan data lokal berbasis **Python (ETL)** dengan sistem informasi dan *dashboard monitoring* berbasis **Google Spreadsheet, Google Drive Archive, & Google Apps Script (Web App)**.

Proyek ini dirancang untuk menyederhanakan proses pembaruan data AR dan Pelunasan secara berkala—mulai dari ekstraksi data mentah, standarisasi format tanggal, pembersihan rekonsiliasi penerimaan kas/bank, pengarsipan otomatis bulanan ke Google Drive privat, injeksi idempotensi ke Google Spreadsheet, hingga visualisasi interaktif **Daftar Piutang**, **Riwayat Pelunasan**, **Nomor Pelanggan (Nopel)**, **Ringkasan Analisis**, dan **Watchlist** melalui antarmuka web modern.

---

## 🔄 Alur Kerja Sistem (System Workflow)

Secara keseluruhan, sistem ini bekerja melalui **2 tahapan utama**: **Pipeline Otomatisasi Data (Dapur Python)** dan **Dashboard Web App (Google Apps Script)**.

```text
[Data Mentah AR (ARVIEWER.xlsm) & Pelunasan (Pelunasan.xls)] 
                           │
                           ▼
┌────────────────────────────────────────────────────────────────────────┐
│ EKSEKUTOR UTAMA: Perbarui Data AR.py                                   │
├────────────────────────────────────────────────────────────────────────┤
│  1. 1_CopyData.py              -> Ekstraksi & salin sheet sumber AR    │
│  2. 2_AdjDateFormat.py         -> Standarisasi format tanggal Indo     │
│  3. 3_CleanerAccPelunasan.py    -> Pembersihan data Pelunasan Accurate  │
│  4. 4_FilterPelunasan_Master.py -> Master lokal, filter window 45 hari, │
│                                   arsip bulanan JSON Drive, & Sheets SS│
│  5. 5_ARInjectionToSS.py       -> Idempotent injection AR ke Sheets SS │
└────────────────────────────────────────────────────────────────────────┘
                           │ (Menggunakan config.conf, credentials.json,
                           │  & client_secret.json / token_drive.json)
                           ▼
[Google Spreadsheet & Google Drive Archive]
                           │
                           ▼
┌────────────────────────────────────────────────────────────────────────┐
│ GOOGLE APPS SCRIPT & WEB APP (Dapur/Asset/)                            │
├────────────────────────────────────────────────────────────────────────┤
│  • Code.gs / Pelunasanc.gs / Ringkasan.gs / Watchlist.gs / Nopel.gs   │
│  • Index.html & Pelunasan.html (Struktur Layout & Modal)               │
│  • Index-js.html & Pelunasan-js.html (Client Logic, Cache, & Canvas)   │
│  • Index-css.html & Pelunasan-css.html (Styling & Datepicker Theme)    │
│  • Theme_wrapper.xml (Blogger/Portal Iframe Parent Host Bridge)        │
└────────────────────────────────────────────────────────────────────────┘
```

### Detail Alur Proses:
1. **Inisiasi (`Perbarui Data AR.py`)**  
   Pengguna menjalankan skrip utama `Perbarui Data AR.py` sebagai *orchestrator*. Skrip memeriksa kelengkapan modul, membersihkan berkas `.xlsx` sementara terdahulu, menyalin `Pelunasan.xls` ke direktori kerja, lalu mengeksekusi sub-skrip secara berurutan.
2. **Tahap 1: Ekstraksi Data AR Mentah (`1_CopyData.py`)**  
   Membaca berkas AR mentah dari *path* yang ditentukan pada `config.conf` (contoh: `ARVIEWER.xlsm`), mendeteksi baris tajuk secara otomatis (*auto header detection*), mengekstrak kolom ke `ARClean_temp.xlsx`, dan mengabaikan baris kosong.
3. **Tahap 2: Penyesuaian Format Tanggal AR (`2_AdjDateFormat.py`)**  
   Melakukan standarisasi format kolom tanggal (`Tgl Faktur` dan `Jatuh Tempo`) ke format standar Indonesia (contoh: `DD Mon YYYY`) agar seragam saat diolah oleh rumus Google Spreadsheet maupun Google Apps Script.
4. **Tahap 3: Pembersihan Data Pelunasan (`3_CleanerAccPelunasan.py`)**  
   Jika opsi `conf_pay = Ya` aktif di `config.conf`, skrip membaca `Pelunasan.xls` mentah dari Accurate, memetakan tajuk kolom, membersihkan nilai desimal angka ribuan, menyaring transaksi valid (`No. Form`), dan menghasilkan `Pelunasan_temp.xlsx`.
5. **Tahap 4: Manajemen Master Pelunasan, Arsip Drive, & Cloud (`4_FilterPelunasan_Master.py`)**  
   Menggabungkan data pelunasan baru dengan arsip lokal `Master/Master_Pelunasan.xlsx` (deduplikasi berdasarkan `No. Form` & `No. Faktur`), mencocokkan *Nama Penjual* via referensi piutang, membagi data ke dalam jendela aktif (-45 s/d +45 hari) untuk diunggah ke Google Sheets, serta mengunggah transaksi arsip lampau (&lt; -45 hari) per bulan dalam format JSON ke Google Drive privat via OAuth 2.0.
6. **Tahap 5: Injeksi Data AR ke Google Sheets (`5_ARInjectionToSS.py`)**  
   Melakukan verifikasi hash SHA-256 terhadap data piutang untuk menjamin sifat *idempotent* (mencegah penulisan ulang jika data 100% identik dengan Cloud), mengosongkan rentang lama, mengunggah baris data baru ke Google Sheets, dan mencatatkan cap waktu pembaruan otomatis.
7. **Tahap 6: Penyajian Informasi & Multi-Feature Dashboard (`Dapur/Asset/`)**  
   Google Apps Script membaca basis data Sheets dan Google Drive untuk disajikan ke pengguna melalui Web App yang memiliki fitur keamanan token sesi, pembatasan brute force, filter hak akses multi-grup, integrasi salin/bagikan gambar pratinjau (WhatsApp canvas), serta iframe parent bridge handshake.

---

## 📁 Struktur Direktori

```text
Site-AR-Info/
├── Dapur/
│   ├── Asset/
│   │   ├── Code.gs                   # Backend GAS utama (Auth, Routing, Token Sesi, Cache)
│   │   ├── Pelunasanc.gs             # Backend GAS data Pelunasan & integrasi Arsip Drive JSON
│   │   ├── Ringkasan.gs              # Modul analisa metrik & bucket umur piutang
│   │   ├── Watchlist.gs              # Modul sinkronisasi Cloud Watchlist pelanggan prioritas
│   │   ├── Nopel.gs                  # Modul pencarian data Nomor Pelanggan (Nopel)
│   │   ├── Index.html                # Kerangka antarmuka utama & modal aplikasi
│   │   ├── Index-js.html             # Client-side JavaScript logika AR, Watchlist, Nopel, & Canvas
│   │   ├── Index-css.html            # Styling khusus antarmuka utama & watermark
│   │   ├── Pelunasan.html            # Komponen tampilan tabel & workspace riwayat Pelunasan
│   │   ├── Pelunasan-js.html         # Client-side JavaScript modul Pelunasan & kustom kalender
│   │   ├── Pelunasan-css.html        # Styling khusus datepicker popover & tabel Pelunasan
│   │   ├── Theme_wrapper.xml         # Wrapper template Blogger / Portal Iframe Parent Host
│   │   └── logo-nav.png              # Aset gambar logo resmi PT Prima Tunggal Mandiri
│   ├── Master/
│   │   ├── Master_Pelunasan.xlsx     # Database akumulatif lokal riwayat pelunasan
│   │   └── .cache_hash_pelunasan.txt # Cache hash SHA-256 deteksi perubahan data pelunasan
│   ├── __init__.py                   # Inisialisasi package Python Dapur
│   ├── 1_CopyData.py                 # Langkah 1: Ekstraksi data sumber AR (ARVIEWER.xlsm)
│   ├── 2_AdjDateFormat.py            # Langkah 2: Normalisasi format tanggal AR
│   ├── 3_CleanerAccPelunasan.py      # Langkah 3: Ekstraksi & pembersihan Pelunasan.xls
│   ├── 4_FilterPelunasan_Master.py   # Langkah 4: Master pelunasan, split arsip Drive & Sheets
│   ├── 5_ARInjectionToSS.py          # Langkah 5: Injeksi data AR ke Google Sheets (Idempotent)
│   ├── .cache_hash_piutang.txt       # Cache hash SHA-256 deteksi perubahan data AR
│   ├── client_secret.json            # Kredensial OAuth 2.0 untuk sinkronisasi arsip Google Drive
│   ├── config.conf                   # File konfigurasi utama (path, URL Sheets/Drive, opsi)
│   ├── credentials.json              # Kredensial Google Service Account (Google Sheets API)
│   ├── token_drive.json              # Token sesi terotorisasi Google Drive API
│   └── Pelunasan.xls                 # File salinan sumber pelunasan kerja sementara
├── Perbarui Data AR.py               # Skrip eksekutor utama pipeline otomatisasi data
├── Pelunasan.xls                     # File sumber riwayat pelunasan mentah di root (opsional)
└── README.md                         # Dokumentasi sistem
```

---

## 🛠️ Prasyarat & Instalasi

Sebelum menjalankan otomatisasi pembaruan data, pastikan lingkungan Anda telah memenuhi prasyarat berikut:

### 1. Lingkungan Python
Pastikan **Python 3.8+** telah terpasang di komputer Anda. Pasang seluruh dependensi yang diperlukan melalui pip:

```bash
pip install pandas openpyxl xlrd python-calamine gspread google-api-python-client google-auth-oauthlib google-auth
```

### 2. Autentikasi Google Cloud & Google Drive
Terdapat dua mekanisme autentikasi Google API yang digunakan sistem:
1. **Google Service Account (`credentials.json`)**  
   Digunakan oleh `4_FilterPelunasan_Master.py` dan `5_ARInjectionToSS.py` untuk menulis data langsung ke Google Sheets.
   - Buat Service Account di [Google Cloud Console](https://console.cloud.google.com/).
   - Aktifkan **Google Sheets API** dan **Google Drive API**.
   - Unduh JSON key, beri nama `credentials.json`, dan tempatkan di folder `Dapur/`.
   - Bagikan (*Share*) akses **Editor** Google Spreadsheet target ke email Service Account (`client_email`).
2. **Google Drive OAuth 2.0 Client (`client_secret.json`)**  
   Digunakan untuk mengunggah dan memperbarui berkas arsip JSON bulanan ke folder Google Drive pribadi/perusahaan tanpa batasan kuota Service Account.
   - Buat kredensial berjenis **OAuth Client ID** (*Desktop Application*).
   - Unduh file JSON tersebut, beri nama `client_secret.json`, dan letakkan di dalam folder `Dapur/`.
   - Pada eksekusi perdana, skrip akan membuka peramban untuk meminta izin login dan secara otomatis membuat `token_drive.json`.

### 3. Konfigurasi (`Dapur/config.conf`)
Sesuaikan parameter pada berkas `Dapur/config.conf` dengan lingkungan kerja Anda:

```ini
[DIR]
arvi = E:\ADM IRC AND ZN\ARVIEWER.xlsm
arvi_ar_sheet = Source

[URL]
url_ss = https://docs.google.com/spreadsheets/d/ID_SPREADSHEET_ANDA/edit
url_ss_sheet = Piutang
url_ss_sheet_pay = Pelunasan
url_drive_priv = https://drive.google.com/drive/folders/ID_FOLDER_DRIVE_ARSIP

[CONF]
conf_pay = Ya
```

---

## 🚀 Cara Penggunaan

### A. Memperbarui Data AR & Pelunasan (Lokal ke Google Cloud)
Cukup jalankan berkas eksekutor utama dari terminal atau dengan klik dua kali:

```bash
python "Perbarui Data AR.py"
```

Alur yang dijalankan secara otomatis:
1. Validasi keberadaan folder `Dapur` dan menyalin `Pelunasan.xls` jika ditemukan di *root*.
2. Memeriksa kelengkapan file konfigurasi dan skrip prasyarat.
3. Menghapus berkas `.xlsx` sisa pemrosesan sebelumnya (kecuali master).
4. Menjalankan `1_CopyData.py` (ekstraksi AR mentah).
5. Menjalankan `2_AdjDateFormat.py` (penyesuaian format tanggal).
6. Menjalankan `3_CleanerAccPelunasan.py` (pembersihan data pelunasan).
7. Menjalankan `4_FilterPelunasan_Master.py` (sinkronisasi master lokal, arsip Google Drive JSON bulanan, dan Google Sheets).
8. Menjalankan `5_ARInjectionToSS.py` (injeksi data piutang dengan pengecekan hash identik).

### B. Deployment Dashboard Web App (Google Apps Script)
Untuk memasang antarmuka web pada Google Apps Script:
1. Buka Google Spreadsheet basis data Anda.
2. Buka **Extensions** > **Apps Script**.
3. Tambahkan seluruh berkas dari direktori `Dapur/Asset/`:
   - Berkas skrip (`.gs`): `Code.gs`, `Pelunasanc.gs`, `Ringkasan.gs`, `Watchlist.gs`, `Nopel.gs`.
   - Berkas HTML/CSS/JS: `Index.html`, `Index-js.html`, `Index-css.html`, `Pelunasan.html`, `Pelunasan-js.html`, `Pelunasan-css.html`.
4. Sesuaikan konfigurasi domain induk yang diizinkan pada variabel `ALLOWED_PARENT_HOSTS` di `Code.gs` jika menggunakan wrapper *iframe*.
5. Klik **Deploy** > **New deployment** > pilih **Web app**.
6. Atur hak akses eksekusi dan siapa saja yang dapat mengakses, lalu klik **Deploy**.
7. Jika diintegrasikan ke portal web/Blogger, pasang skrip iframe bridge menggunakan `Theme_wrapper.xml`.

---

## 🔒 Catatan Keamanan

- **Jangan pernah** mengunggah (*commit/push*) berkas `credentials.json`, `client_secret.json`, maupun `token_drive.json` asli ke repositori publik.
- Sistem web telah dilengkapi dengan mitigasi keamanan: *brute-force lockout* (maksimal 3 kali percobaan salah sandi dengan *lockout* 15 menit), enkripsi kata sandi *salted* SHA-256 (`SHA256$salt$hash`), validasi domain induk (*parent origin handshake*), serta perlindungan watermarking visual dinamis.

---

## 📜 Lisensi

Proyek ini dikembangkan untuk keperluan internal perusahaan. Silakan sesuaikan dengan kebutuhan organisasi Anda.

---

*Dikembangkan oleh [ACC-TAX-REIGHTEEN](https://github.com/ACC-TAX-REIGHTEEN)*