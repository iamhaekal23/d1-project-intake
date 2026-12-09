# Laporan bug integrasi untuk tim D-1 (Minggu 10)

Dari: Alfi Mifta Nurhakim (E-3, penguji integrasi). Tanggal: 9 Desember 2026.

**Versi yang diuji:**
- D-1 `c17de57` (repo `iamhaekal23/d1-project-intake`, branch `main`), dijalankan lokal di port 3000. Database direset dengan `db:push` dan `db:seed`.
- F-1 `4b7c6eb`
- F-2 `253fd46`
- E-3 `d485650`

Bukti tangkapan layar ada di repo E-3: `bukti/minggu10/integrasi/` (branch `dev`).

---

## BUG-INT-08 (P0): D-1 menerima JWT apa pun tanpa memeriksa tanda tangan

**Lokasi:** `src/middleware/authContext.js`, fungsi `decodeJwtPayload` (baris 20–29) dan `authContext` (baris 109–122)

Token tiga segmen hanya di-decode dengan base64. Tanda tangan, algoritma, dan `exp` tidak diperiksa. Peran pelaku (`actorRole`) diambil langsung dari klaim `roleCode` yang ditulis sendiri oleh pengirim token.

**Cara mengulang:**

1. Buat token palsu:
   - header `{"alg":"HS256","typ":"JWT"}`
   - payload `{"accountId":"palsu","roleCode":"PM"}`
   - tanda tangan sembarang, misalnya `abc`
2. `GET http://localhost:3000/api/v1/projects/01924b1e-7f32-7a81-9b12-45e8a1234567` dengan `Authorization: Bearer <token palsu>`.
3. **Hasil:** 200, data proyek dikirim. **Harapan:** 401 UNAUTHORIZED.

Bukti: `D1-07_d1-terima-jwt-palsu-200-bug-int-08.png` (8 Desember 2026).

**Dampak:**
- Siapa pun bisa membaca semua data proyek.
- Siapa pun bisa mengaku sebagai PM atau AM dan menjalankan aksi yang dibatasi `requireRole`, misalnya menerima atau mendaftarkan proyek.
- Audit D-1 mencatat `actorUserId` palsu.

**Usulan perbaikan:** pilih salah satu.

- **A. Verifikasi lokal.** Pakai `jsonwebtoken`, sama seperti F-2:
  ```js
  const jwt = require('jsonwebtoken');
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  ```
  `JWT_SECRET` diisi sama dengan secret F-1. Bila gagal, `req.authMode = 'INVALID_TOKEN'` dan `requireAuth` menjawab 401.
- **B. Verifikasi ke F-1.** Panggil `POST /auth/verify-token` milik F-1 (v0.8.x). Cara ini juga menolak akun yang sudah dinonaktifkan.

**Catatan tambahan:** token tetap `token-coo` (baris 63–72) dan `mock-jwt-token-f1-account-manager-2026` (baris 51–60) diterima tanpa syarat. Sebaiknya keduanya hanya aktif bila ada flag mode demo, misalnya `ALLOW_DEMO_TOKENS=true`. Kalau tidak, siapa pun yang tahu string-nya punya akses penuh.

**Uji ulang yang akan saya lakukan:**
- Token palsu → 401.
- Token F-1 asli → 200.
- Token F-1 kedaluwarsa → 401.

---

## BUG-INT-18 (P2): data PM dan AM di seed D-1 tidak cocok dengan F-1/F-2

**Lokasi:** `scripts/seed.js` baris 9–19 (`DEFAULT_AM`, `DEFAULT_PMS`) dan 22–47 (`fetchEmployeesFromF2`)

**Akar masalah:**

1. Seeder mencoba mengambil pegawai dari F-2 dengan `Authorization: Bearer token-coo` (baris 28).
2. Sejak F-2 memverifikasi JWT F-1 (HS256), token itu ditolak 401.
3. Seeder lalu diam-diam memakai `DEFAULT_PMS`. Isinya UUID `…7a01`–`…7a05` dengan nama anggota D-1, dan tidak sesuai dengan data F-2.

**Akibat yang terlihat di E-3:**

| Data D-1 | Di D-1 | Di F-2 / F-1 |
|---|---|---|
| PM proyek `…4567`: `pmEmployeeId` `…7a01` | Haekal Khadafy | **Sandy Walsh** (Project Manager) di F-2 |
| PM proyek `…4002`: `pmEmployeeId` `…7a02` | Rama Sadea Putra | **Tidak ada** di F-2 (404) |
| `amEmployeeId` semua proyek: `01929b4a-6e2a-7b3f-8c71-0ab4e3d9f2a1` | Fikri Lazuardi Fadilla | Ini **accountId** F-1 milik `super.admin`, bukan employeeId |

Bukti: R-16a (nama PM dari F-2), D1-10b (respons D-1 dengan `amEmployeeId`), D1-10a dan D1-11a (banner F-2 404 untuk proyek `…4002`).

**Usulan perbaikan:**

1. Ganti `DEFAULT_PMS` dengan employeeId PM yang benar-benar ada di seed F-2 `database/schema.sql`. Pakai juga nama yang sama dengan F-2.
2. Isi `amEmployeeId` dengan employeeId AM dari F-2, bukan accountId F-1. Field ini bernama *employee*Id, dan di OpenAPI D-1 formatnya UUID pegawai.
3. Bila tetap ingin mengambil dari F-2 saat seeding, pakai JWT F-1 asli (login dulu ke F-1), bukan `token-coo`. Saring juga hanya pegawai berjabatan PM, karena `availablePMs[0]` sekarang bisa berisi pegawai mana saja.
4. Tampilkan peringatan yang jelas bila seeder jatuh ke data cadangan.

**Catatan:** E-3 memakai `pmEmployeeId` `…7a01` dari D-1 untuk mengambil nama dan jabatan PM dari F-2. Jadi perbaikan ini langsung terlihat di halaman Ringkasan Data E-3.

---

## Yang saya butuhkan dari tim D-1

1. Konfirmasi bahwa kedua bug ini diterima, beserta nama penanggung jawabnya.
2. Commit perbaikan, supaya bisa saya uji ulang dari E-3.

Terima kasih.
