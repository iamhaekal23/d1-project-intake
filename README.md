# Modul D1: Registrasi Proyek dan Project Intake
**Enterprise Resource Planning (ERP) PT Anaheim Nimbus Universal**  
*Kelompok 1 / Kelas D*

[![OpenAPI Spec](https://img.shields.io/badge/OpenAPI-3.0.3-brightgreen.svg)](openapi/openapi.yaml)
[![Version](https://img.shields.io/badge/Version-0.3.0-blue.svg)](package.json)
[![Status](https://img.shields.io/badge/Minggu%209-Aturan%20Bisnis%20%26%20Jejak%20Audit-teal.svg)](tests/run-tests.js)

Modul D1 bertindak sebagai **Single Source of Truth (SSOT)** identitas proyek kanonis bagi ekosistem ERP (E1, E2, E3, E5, dan D3). Versi `0.3.0` dilengkapi penegakan aturan bisnis sisi server (**BR-01 s.d. BR-03**), pemisahan tegas autentikasi **F-1 Live JWT** vs **Mode Demo Lokal**, jejak audit permanen **8 elemen** (*append-only* dengan *rollback* transaksi & *idempotency*), serta skrip pengujian otomatis.

---

## 1. Lingkungan & Cara Menjalankan Aplikasi

### Prasyarat
* **Runtime:** Node.js v18+ (diuji pada Node.js v22) & npm
* **Basis Data:** SQLite (`prisma/dev.db`) melalui Prisma ORM `^6.19.3`
* **Variabel Lingkungan (`.env` opsional — tersedia di `.env.example`):**
  ```env
  PORT=3000
  DATABASE_URL="file:./dev.db"
  F1_API_URL=http://localhost:4100
  F2_API_URL=http://localhost:8080
  F6_API_URL=http://localhost:8000
  ```

### Instalasi, Seed Data Fiktif, Menjalankan Server, & Pengujian
```bash
# 1. Kloning repositori & masuk ke direktori
git clone https://github.com/iamhaekal23/d1-project-intake.git
cd d1-project-intake

# 2. Pasang dependensi
npm install

# 3. Sinkronisasi Prisma Client & skema SQLite
npx prisma generate
npx prisma db push

# 4. Muat data fiktif awal (4 siklus status proyek + 9 log audit awal)
npm run db:seed

# 5. Jalankan peladen aplikasi (Port 3000)
npm start

# 6. Jalankan pengujian otomatis BR-01..BR-03 & AU-01..AU-06 (15 skenario)
npm test
```

> **Pemulihan Data Awal:** Jalankan `npm run db:seed` kapan saja setelah pengujian untuk mengembalikan 4 proyek fiktif awal ke `prisma/dev.db`.

### Akses Layanan
* **Antarmuka Web (UI Dasbor & Panel Audit):** [http://localhost:3000](http://localhost:3000)
* **Base URL REST API:** `http://localhost:3000/api/v1`
* **Endpoint Jejak Audit (Hanya Baca):** `http://localhost:3000/api/v1/audit-logs`
* **Prisma Studio (GUI Database):** `npm run db:studio`

---

## 2. Pemisahan Autentikasi F1 Live vs Mode Demo Lokal

Sebagai tindak lanjut evaluasi UTS D1, aplikasi memisahkan secara tegas dua mode sesi baik pada backend maupun antarmuka (*sidebar* dan *top bar*):

1. **Login Layanan F-1 (Live JWT) — `POST /api/v1/auth/login` (`strictF1: true`):**
   * Diakses melalui tombol hijau **"Login Layanan F-1 (Live JWT)"** di *sidebar* atau langsung via REST API.
   * Menggunakan kredensial fiktif peladen F-1 (Port 4100), misal `account.manager`, `yuril.salsabila`, atau `dwi.saputra` dengan kata sandi uji `Password123!`.
   * Menampilkan lencana hijau **`F-1 Live JWT`**. Jika kredensial salah (`401`) atau F-1 luring (`503`), sistem menolak secara eksplisit tanpa *silent fallback*.
2. **Switch Akun Demo Lokal (Simulasi) — `POST /api/v1/auth/demo-switch`:**
   * Diakses melalui *dropdown* **"Switch Akun Demo Lokal (Simulasi)"** di *sidebar*.
   * Menerbitkan token simulasi `demo-local-token:...` dengan penanda `authMode: DEMO_LOCAL` dan lencana amber **`Mode Demo Lokal`** untuk menguji peran **AM** dan **PM** secara lokal.

---

## 3. Aturan Bisnis Utama & Jejak Audit

| Kode | Cakupan Aturan Bisnis (Ditegakkan di Server & UI) |
| :--- | :--- |
| **BR-01** | **Validasi Draf & Jadwal Proyek:** Hanya peran `AM` (`403` jika `PM`), nama proyek minimal 5 karakter (`400`), format tanggal `YYYY-MM-DD`, `targetEndDate >= startDate`, dan nilai indikatif tidak negatif. |
| **BR-02** | **Keputusan Handover PM & Registrasi:** Hanya peran `PM` pada status `UNDER_REVIEW` (`403`/`409`). Tolak wajib catatan revisi $\ge 20$ karakter (`400`). Setuju mengubah status menjadi `REGISTERED` serta menerbitkan kode kanonis `YYYYXX` secara atomik. |
| **BR-03** | **Proteksi Hapus Draf & API Kanonis:** `DELETE` hanya diizinkan oleh peran `AM` pada status `DRAFT` (`403`/`400`) dan **tidak menghapus log audit**. Endpoint kanonis `GET /api/v1/projects/{projectId}` wajib Bearer token (`401`) dan parameter UUID v7 (`400`). |

### Jaminan Jejak Audit (`ProjectAuditLog`)
* **8 Elemen Wajib:** `eventId` (UUID v7), `timestamp` (ISO 8601 WIB `+07:00`), `actor` (`userId`, `name`, `role`, `authMode`), `action` & `entityType`/`objectId`, `before`/`after` (nilai sensitif disamarkan), `outcome` (`SUCCESS`/`REJECTED`/`IDEMPOTENT_REPLAY`) & `reason`, `correlationId` (`X-Correlation-Id`), serta `service` (`d1-project-intake` v`0.3.0`).
* **Konsistensi Atomik & Rollback (AU-05):** Mutasi data bisnis dan penulisan audit dibungkus `prisma.$transaction`. Pengujian *rollback* dapat disimulasikan di lingkungan non-produksi dengan header `X-Simulate-Audit-Failure: true` (merespons `503 AUDIT_WRITE_FAILED`, `rolledBack: true`).
* **Anti-Duplikasi / Retry (AU-06):** Header `Idempotency-Key` pada `POST /projects`, `/handover`, `/approve`, dan `/reject` mencegah mutasi/kode kanonis ganda dan mencatat percobaan ulang sebagai `IDEMPOTENT_REPLAY`.
* **Persistensi & Immutable (AU-04):** Tersimpan di SQLite (tetap terbaca setelah server di-*restart*). Seluruh upaya `PUT`/`PATCH`/`DELETE` ke `/api/v1/audit-logs/:eventId` ditolak `403 AUDIT_LOG_IMMUTABLE`.

---

## 4. Ringkasan Endpoint & Contoh Pengujian cURL

| Metode & Endpoint | Kegunaan | Hak Akses / Catatan |
| :--- | :--- | :--- |
| `POST /api/v1/auth/login` | Login nyata ke layanan F-1 (`strictF1: true`) | Publik |
| `POST /api/v1/auth/demo-switch` | Ambil token simulasi lokal (`AM`/`PM`) | Publik (`DEMO_LOCAL`) |
| `GET /api/v1/auth/session` | Cek sesi & mode autentikasi aktif | Bearer Token |
| `GET /api/v1/projects` | Koleksi proyek berpaginasi & filter | E1, E2, Internal D1 |
| `GET /api/v1/projects/{projectId}` | Detail 1 proyek kanonis (wajib UUID v7) | Bearer Token (E2, E3, E5, D3) |
| `POST /api/v1/projects` | Buat draf proyek baru (**BR-01**) | Bearer Token (`AM`) |
| `PUT /api/v1/projects/{projectId}` | Ubah data proyek non-`REGISTERED` | Bearer Token (`AM`) |
| `DELETE /api/v1/projects/{projectId}` | Hapus draf `DRAFT`, audit tetap utuh (**BR-03**) | Bearer Token (`AM`) |
| `POST /api/v1/projects/{projectId}/handover` | Ajukan handover (`UNDER_REVIEW`) | Bearer Token (`AM`) |
| `POST /api/v1/projects/{projectId}/approve` | Sahkan `REGISTERED` + kode `YYYYXX` (**BR-02**) | Bearer Token (`PM`), `Idempotency-Key` |
| `POST /api/v1/projects/{projectId}/reject` | Tolak handover, catatan $\ge 20$ kar (**BR-02**) | Bearer Token (`PM`), `Idempotency-Key` |
| `PATCH /api/v1/projects/{projectId}/documents-status` | Perbarui status WI-01 & flag `poReceived` | Bearer Token |
| `GET /api/v1/projects/{projectId}/charter` | Unduh PDF Project Charter (`REGISTERED`) | Internal D1, E1 |
| `GET /api/v1/audit-logs` | Baca jejak audit (filter & urutan waktu) | Bearer Token (`AM`/`PM`) |
| `PUT` / `DELETE /api/v1/audit-logs/{eventId}` | Ditolak permanen (`403 AUDIT_LOG_IMMUTABLE`) | Proteksi *append-only* |

### Contoh Cepat cURL (Data Fiktif Seed)
```bash
# 1. Ambil token demo AM (untuk live F-1 gunakan POST /api/v1/auth/login)
AM_TOKEN=$(curl -s -X POST http://localhost:3000/api/v1/auth/demo-switch \
  -H "Content-Type: application/json" -d '{"role":"AM"}' \
  | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken)")

# 2. Ambil detail proyek kanonis REGISTERED (wajib UUID v7 & Bearer token)
curl -i "http://localhost:3000/api/v1/projects/01924b1e-7f32-7a81-9b12-45e8a1234567" \
  -H "Authorization: Bearer $AM_TOKEN"

# 3. Baca 5 catatan jejak audit terbaru
curl -s "http://localhost:3000/api/v1/audit-logs?limit=5&order=desc" \
  -H "Authorization: Bearer $AM_TOKEN"
```

---

## 5. Lokasi Artefak, Skrip Uji, & Paket Bukti

* **Kontrak OpenAPI v0.3.0:** [`openapi/openapi.yaml`](openapi/openapi.yaml)
* **Skrip Uji Otomatis (BR-01..BR-03 & AU-01..AU-06):** [`tests/run-tests.js`](tests/run-tests.js)
* **Skrip Seed Data Fiktif:** [`scripts/seed.js`](scripts/seed.js)
* **Paket Bukti Minggu 9 & Regresi B-A1:** [`bukti/`](bukti/)
* **Arsip Bukti UTS & Pertemuan Sebelumnya:** [`docs/evidence/`](docs/evidence/)