# Modul D-1: Registrasi Proyek dan Project Intake

**Enterprise Resource Planning (ERP) PT Anaheim Nimbus Universal — Kelompok 1 / Kelas D**

Layanan ini menangani inisiasi draf proyek, validasi kelengkapan dokumen serah terima (`WI-01` & `PO`), alur *handover* Account Manager (AM) ke Project Manager (PM), penerbitan kode proyek kanonis tahunan (`YYYYXX`), pengunduhan PDF Project Charter, pencatatan jejak audit permanen 8 elemen, serta penyediaan REST API kanonis (*Single Source of Truth*) bagi modul hilir (**D-2, E-2, E-3, E-5, D-3**).

---

## 1. Lingkungan & Cara Menjalankan Aplikasi

### Prasyarat
* **Node.js** v20.x atau v22.x LTS dan **npm**
* **PostgreSQL** (lokal atau *managed* seperti Neon) sesuai `prisma/schema.prisma`
* Layanan hulu aktif untuk mode integrasi penuh (opsional untuk uji terisolasi):
  * **F-1** (Identitas & Auth): `http://127.0.0.1:4100` (`node demo/local-server.js`)
  * **F-2** (Master SDM): `http://localhost:8080` (`node database/setup.js && npm run dev`)
  * **F-6** (CRM Klien): `http://127.0.0.1:8000` (`php artisan migrate:fresh --seed && php artisan serve --port=8000`)

### Konfigurasi Variabel Lingkungan (`.env`)
Salin `.env.example` menjadi `.env` lalu isi koneksi database dan URL layanan hulu:

```env
PORT=3000
DATABASE_URL="postgresql://USER:PASSWORD@HOST/d1_test?sslmode=require"

# Verifikasi JWT HS256 selaras F-1 (penutupan BUG-INT-08)
JWT_SECRET="ganti-dengan-rahasia-acak-minimal-32-karakter"
ALLOW_DEMO_TOKENS=false
UPSTREAM_TIMEOUT_MS=15000

# URL Layanan Hulu (lokal atau URL deploy publik)
F1_API_URL=http://127.0.0.1:4100
F2_API_URL=http://localhost:8080
F6_API_URL=http://127.0.0.1:8000
```

### Instalasi, Seed/Reset Data Fiktif, Menjalankan Server, & Pengujian

```bash
# 1. Kloning repositori & masuk ke direktori
git clone https://github.com/iamhaekal23/d1-project-intake.git
cd d1-project-intake

# 2. Pasang dependensi (otomatis menjalankan prisma generate via postinstall)
npm install

# 3. Salin contoh environment lalu sesuaikan DATABASE_URL pada .env
cp .env.example .env

# 4. Terapkan migrasi skema PostgreSQL
npx prisma migrate deploy

# 5. Muat data fiktif awal secara idempotent (4 siklus proyek + 9 log audit 8 elemen)
npm run db:seed

#    Atau kosongkan seluruh data uji & kembalikan ke 4 proyek awal yang bersih:
node scripts/seed.js --reset

# 6. Jalankan peladen aplikasi (Port 3000)
npm start

# 7. Jalankan pengujian otomatis (16 skenario: SEC-01 JWT, BR-01..BR-03, AU-01..AU-06)
npm test
```

### Akses Layanan
* **Antarmuka Web UI:** `http://localhost:3000`
* **Health Check Layanan & DB:** `http://localhost:3000/api/v1/health`
* **REST API Proyek Kanonis:** `http://localhost:3000/api/v1/projects`
* **REST API Jejak Audit:** `http://localhost:3000/api/v1/audit-logs`

---

## 2. Autentikasi F-1 Live JWT & Kontrol Akses (RBAC)

* **Verifikasi Tanda Tangan HS256 (`BUG-INT-08`):** Seluruh permintaan ber-token diverifikasi tanda tangan kriptografi (`HS256`) dan masa berlakunya (`exp`) menggunakan `JWT_SECRET` yang selaras dengan F-1. Token palsu, rusak, atau kedaluwarsa ditolak **HTTP 401 `UNAUTHORIZED`**.
* **Penguncian Mode Demo (`ALLOW_DEMO_TOKENS=false`):** Secara bawaan token demo statis (`token-coo`, `mock-jwt-token-...`, `demo-local-token:...`) dan endpoint `/api/v1/auth/demo-switch` ditolak (`401`/`403`) agar lingkungan pengujian dan produksi selalu memakai JWT nyata F-1.
* **Akun Uji Live F-1 (`seed/seed-accounts.json`):**
  * **AM (Aktif):** `account.manager@anaheimnimbus.co.id` (inisiasi draf, ubah/hapus draf, kelengkapan WI-01/PO, ajukan *handover*)
  * **PM (Aktif):** `pm.uji@anaheimnimbus.co.id` (verifikasi *handover*, tolak revisi $\ge 20$ karakter, setujui `REGISTERED` & kode `YYYYXX`)
  * **PM Nonaktif (Uji Tolak 403):** `icha.aprilia@anaheimnimbus.co.id`

---

## 3. Aturan Bisnis Utama & Jejak Audit

* **BR-01 (Validasi Draf & Jadwal):** Hanya peran `AM`; nama proyek minimal 5 karakter, format tanggal `YYYY-MM-DD`, `targetEndDate >= startDate`, `indicativeValue >= 0`.
* **BR-02 (Keputusan Handover PM & Pengecualian PO):** Hanya peran `PM` pada status `UNDER_REVIEW`; penolakan wajib menyertakan catatan revisi minimal 20 karakter (`REVISI_HANDOVER`); persetujuan menerbitkan kode kanonis 6 digit `YYYYXX` (`REGISTERED`, `active: true`) dengan `poReceived` terpisah sebagai pengunci penagihan modul **D-2**.
* **BR-03 (Proteksi Hapus & Isolasi Data Kanonis):** Penghapusan hanya diizinkan oleh `AM` pada status `DRAFT` tanpa menghapus riwayat audit; endpoint publik kanonis tidak mengekspos `indicativeValue` maupun `auditLogs`.

### Jaminan Jejak Audit (`ProjectAuditLog`)
* **8 Elemen Permanen:** `eventId` (UUID v7), `timestamp` (ISO 8601 WIB `+07:00`), `actor` (`userId`, `name`, `role`, `authMode`), `action`, `entityType` & `objectId`, `before`/`after`, `outcome` (`SUCCESS`/`REJECTED`/`FAILED`/`IDEMPOTENT_REPLAY`) + `reason`, serta `correlationId` & `service`.
* **Atomik & Rollback (`AU-05`):** Kegagalan penulisan audit (disimulasikan via `X-Simulate-Audit-Failure: true`) membatalkan transaksi bisnis (`HTTP 503 AUDIT_WRITE_FAILED`).
* **Idempotensi (`AU-06`):** Mendukung header `Idempotency-Key` pada `POST /projects`, `/handover`, `/approve`, `/reject` agar pengiriman ulang tidak menerbitkan kode ganda.
* **Append-Only (`AU-04`):** Percobaan `PUT`/`DELETE` pada `/api/v1/audit-logs/:eventId` selalu ditolak `HTTP 403 AUDIT_LOG_IMMUTABLE`.

---

## 4. Ringkasan Endpoint & Contoh Pengujian cURL

| Metode & Path | Peran / Auth | Fungsi Utama |
| :--- | :--- | :--- |
| `GET /api/v1/health` | Publik | Cek kesehatan server, koneksi PostgreSQL, & status konfigurasi hulu |
| `POST /api/v1/auth/login` | Publik | Proxy autentikasi nyata ke layanan F-1 (`strictF1: true`) |
| `GET /api/v1/auth/session` | Bearer JWT | Memeriksa status sesi, mode autentikasi, dan token tersamar |
| `GET /api/v1/clients` & `GET /api/v1/referensi/sdm` | Bearer JWT | Adapter referensi Klien (F-6) dan Master SDM/PM (F-2) |
| `GET /api/v1/projects` & `GET /api/v1/projects/:projectId` | Bearer JWT | API proyek kanonis (paginasi, filter, detail tunggal) untuk D-2, E-2, E-3, E-5, D-3 |
| `POST /api/v1/projects` & `PUT /api/v1/projects/:projectId` | `AM` | Inisiasi & pembaruan draf proyek (`BR-01`) |
| `PATCH /api/v1/projects/:projectId/documents-status` | `AM` | Pembaruan sakelar kelengkapan `WI-01` & status `poReceived` |
| `POST /api/v1/projects/:projectId/handover` | `AM` | Pengajuan serah terima draf ke PM (`UNDER_REVIEW`) |
| `POST /api/v1/projects/:projectId/approve` & `/reject` | `PM` | Pengesahan kode `YYYYXX` (`REGISTERED`) atau tolak revisi $\ge 20$ kar (`BR-02`) |
| `GET /api/v1/projects/:projectId/charter` | Bearer JWT | Unduh dokumen biner PDF Project Charter (khusus status `REGISTERED`) |
| `DELETE /api/v1/projects/:projectId` | `AM` | Hapus draf berstatus `DRAFT` tanpa menghapus jejak audit (`BR-03`) |
| `GET /api/v1/audit-logs` & `GET /api/v1/audit-logs/:eventId` | Bearer JWT | Pembacaan jejak audit permanen (*append-only*) |

### Contoh Cepat cURL (Live F-1 & Data Fiktif Seed)

```bash
# 1. Cek kesehatan layanan & koneksi PostgreSQL
curl -s http://localhost:3000/api/v1/health

# 2. Login AM nyata via F-1 (pastikan F-1 aktif di port 4100)
AM_TOKEN=$(curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"emailOrUsername":"account.manager@anaheimnimbus.co.id","password":"Password123!","strictF1":true}' \
  | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.accessToken||'');")

# 3. Ambil detail proyek kanonis REGISTERED (202601 — CLI-001 PT Maju Jaya, PM Sandy Walsh)
curl -i -H "Authorization: Bearer $AM_TOKEN" \
  http://localhost:3000/api/v1/projects/01924b1e-7f32-7a81-9b12-45e8a1234567

# 4. Baca 5 catatan jejak audit terbaru
curl -s -H "Authorization: Bearer $AM_TOKEN" \
  "http://localhost:3000/api/v1/audit-logs?limit=5&order=desc"
```

---

## 5. Validasi Kontrak, Lokasi Artefak, & Tim Pengembang

* **Spesifikasi OpenAPI 3.0.3 (`v0.3.0`):** `openapi/openapi.yaml` — validasi melalui:
  ```bash
  npx @redocly/cli lint openapi/openapi.yaml --extends=minimal
  ```
* **Skema & Seeder:** `prisma/schema.prisma`, `prisma/migrations/`, dan `scripts/seed.js`
* **Fixture Respons:** `examples/project-canonical-200.json`, `examples/project-canonical-404.json`, `examples/project-list-200.json`
* **Skrip Uji Otomatis:** `tests/run-tests.js` (16 skenario)
* **Paket Bukti:** `bukti/` & `docs/evidence/`