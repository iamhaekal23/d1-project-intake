// scripts/verify-m11-contracts.js
// Uji Kontrak API (CT-01..CT-08) & Pemeriksaan Hak Akses (FM-01..FM-06) — Minggu 11
require('dotenv').config();
const assert = require('assert');
const http = require('http');
const { execSync } = require('child_process');
const path = require('path');
const jwt = require('jsonwebtoken');

const app = require('../server');
const prisma = require('../src/prisma');

const JWT_SECRET = process.env.JWT_SECRET || 'ganti-dengan-rahasia-acak-minimal-32-karakter';
const SEED_REGISTERED = '01924b1e-7f32-7a81-9b12-45e8a1234567'; // 202601
const SEED_REVIEW = '01924b1e-7f32-7a81-9b12-45e8a1234002';     // UNDER_REVIEW
const SEED_DRAFT = '01924b1e-7f32-7a81-9b12-45e8a1234004';      // DRAFT

function mask(token) {
  if (!token) return 'NONE';
  return `${token.slice(0, 10)}...${token.slice(-6)}`;
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}/api/v1` });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  });
}

async function callApi(baseUrl, method, endpoint, { token, body, raw = false } = {}) {
  const headers = {
    Accept: raw ? 'application/pdf,application/json' : 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const contentType = res.headers.get('content-type') || '';
  if (raw && contentType.includes('application/pdf')) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, contentType, buffer: buf, corrId: res.headers.get('x-correlation-id') };
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, contentType, body: data, corrId: res.headers.get('x-correlation-id') };
}

async function main() {
  const rootDir = path.resolve(__dirname, '..');
  console.log('========================================================================');
  console.log('UJI KONTRAK API & PEMERIKSAAN HAK AKSES MINGGU 11 — MODUL D-1');
  console.log('========================================================================');

  execSync('node scripts/seed.js --reset', { cwd: rootDir, stdio: 'inherit' });
  const { server, baseUrl } = await startServer();

  const AM_JWT = jwt.sign(
    {
      accountId: '01929b4a-d456-72aa-8c67-5f6a708192a3',
      employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a97',
      username: 'account.manager',
      name: 'Account Manager',
      roleCode: 'AM'
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: 3600 }
  );

  const PM_JWT = jwt.sign(
    {
      accountId: '01929b4a-e567-73bb-8c78-6a7b8c9d0e14',
      employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a98',
      username: 'pm.uji',
      name: 'PM Uji',
      roleCode: 'PM'
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: 3600 }
  );

  const EXPIRED_JWT = jwt.sign(
    { accountId: '01929b4a-d456-72aa-8c67-5f6a708192a3', roleCode: 'AM' },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: -30 }
  );
  const FAKE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhY2NvdW50SWQiOiJwYWxzdSIsInJvbGVDb2RlIjoiUE0ifQ.tandaTanganPalsu';

  console.log(`\nToken AM Tersamar : ${mask(AM_JWT)}`);
  console.log(`Token PM Tersamar : ${mask(PM_JWT)}\n`);

  const contracts = [];
  const rbacMatrix = [];

  try {
    // CT-01: Health Check
    const c1 = await callApi(baseUrl, 'GET', '/health');
    assert.strictEqual(c1.status, 200);
    assert.strictEqual(c1.body.database, 'connected');
    assert.strictEqual(c1.body.allowDemoTokens, false);
    contracts.push({ id: 'CT-01', endpoint: 'GET /api/v1/health', ok: '200 (DB connected)', fail: '503 (DB down)', status: 'LULUS' });

    // CT-02: Session Introspection & Penolakan JWT 401 pada Resource Terproteksi (BUG-INT-08)
    const sOk = await callApi(baseUrl, 'GET', '/auth/session', { token: AM_JWT });
    const sNoTok = await callApi(baseUrl, 'GET', '/auth/session');
    const sFake = await callApi(baseUrl, 'GET', '/auth/session', { token: FAKE_JWT });
    const sExp = await callApi(baseUrl, 'GET', '/auth/session', { token: EXPIRED_JWT });
    const sDemo = await callApi(baseUrl, 'GET', '/auth/session', { token: 'token-coo' });
    assert.strictEqual(sOk.status, 200);
    assert.strictEqual(sOk.body.authenticated, true);
    assert.strictEqual(sOk.body.authMode, 'F1_LIVE_API');
    assert.strictEqual(sNoTok.status, 200);
    assert.strictEqual(sNoTok.body.authenticated, false);
    assert.strictEqual(sNoTok.body.authMode, 'ANONYMOUS');
    assert.strictEqual(sFake.body.authMode, 'INVALID_TOKEN');
    assert.strictEqual(sExp.body.authMode, 'TOKEN_EXPIRED');
    assert.strictEqual(sDemo.body.authMode, 'DEMO_TOKEN_DISABLED');

    const pNoTok = await callApi(baseUrl, 'GET', `/projects/${SEED_REGISTERED}`);
    const pFake = await callApi(baseUrl, 'GET', `/projects/${SEED_REGISTERED}`, { token: FAKE_JWT });
    const pExp = await callApi(baseUrl, 'GET', `/projects/${SEED_REGISTERED}`, { token: EXPIRED_JWT });
    const pDemo = await callApi(baseUrl, 'GET', `/projects/${SEED_REGISTERED}`, { token: 'token-coo' });
    assert.strictEqual(pNoTok.status, 401);
    assert.strictEqual(pFake.status, 401);
    assert.strictEqual(pExp.status, 401);
    assert.strictEqual(pDemo.status, 401);
    contracts.push({ id: 'CT-02', endpoint: 'GET /api/v1/auth/session', ok: '200 (F1_LIVE_API)', fail: '401 (tanpa/palsu/expired/demo)', status: 'LULUS' });
    rbacMatrix.push({ fitur: 'FM-01 (Sesi & JWT)', diizinkan: 'AM & PM (JWT HS256 sah -> 200)', ditolak: 'Anonim, JWT palsu/expired, token-coo -> 401', hasil: 'LULUS' });

    // CT-03: Proyek Kanonis (List & Detail)
    const pList = await callApi(baseUrl, 'GET', '/projects?page=1&limit=3', { token: PM_JWT });
    const pDet = await callApi(baseUrl, 'GET', `/projects/${SEED_REGISTERED}`, { token: AM_JWT });
    const pBadId = await callApi(baseUrl, 'GET', '/projects/bukan-uuid', { token: AM_JWT });
    const p404 = await callApi(baseUrl, 'GET', '/projects/01924b1e-7f32-7a81-9b12-999999999999', { token: AM_JWT });
    assert.strictEqual(pList.status, 200);
    assert.strictEqual(pDet.status, 200);
    assert.strictEqual(pDet.body.canonicalCode, '202601');
    assert.strictEqual(pDet.body.active, true);
    assert.strictEqual('indicativeValue' in pDet.body, false, 'indicativeValue tidak boleh bocor di API kanonis');
    assert.strictEqual(pBadId.status, 400);
    assert.strictEqual(p404.status, 404);
    contracts.push({ id: 'CT-03', endpoint: 'GET /api/v1/projects & /{id}', ok: '200 (kanonis bebas nominal)', fail: '400 (non-UUID), 401, 404', status: 'LULUS' });

    // CT-04: Buat & Ubah Draf Proyek (FM-02)
    const dPmForbid = await callApi(baseUrl, 'POST', '/projects', {
      token: PM_JWT,
      body: { projectName: 'Draf Ditolak PM', clientId: 'CLI-001', startDate: '2026-12-01', targetEndDate: '2027-02-01', indicativeValue: 100000000 }
    });
    const dBadVal = await callApi(baseUrl, 'POST', '/projects', {
      token: AM_JWT,
      body: { projectName: 'ABCD', clientId: 'CLI-001', startDate: '2026-12-10', targetEndDate: '2026-12-01' }
    });
    const dCreate = await callApi(baseUrl, 'POST', '/projects', {
      token: AM_JWT,
      body: {
        projectName: 'Uji Kontrak Minggu 11 ERP',
        clientId: 'CLI-001',
        clientName: 'PT Maju Jaya',
        pmEmployeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01',
        pmName: 'Sandy Walsh',
        startDate: '2026-12-01',
        targetEndDate: '2027-03-01',
        indicativeValue: 250000000
      }
    });
    assert.strictEqual(dPmForbid.status, 403);
    assert.strictEqual(dBadVal.status, 400);
    assert.strictEqual(dCreate.status, 201);
    const createdId = dCreate.body.data.projectId;
    contracts.push({ id: 'CT-04', endpoint: 'POST/PUT /api/v1/projects', ok: '201/200 (AM -> DRAFT)', fail: '400 (validasi), 403 (PM)', status: 'LULUS' });
    rbacMatrix.push({ fitur: 'FM-02 (Draf Proyek)', diizinkan: 'AM -> 201 Created (DRAFT)', ditolak: 'PM -> 403 FORBIDDEN_ROLE', hasil: 'LULUS' });

    // CT-05: Kelengkapan WI-01 & Status PO (FM-03)
    const putPmForbid = await callApi(baseUrl, 'PUT', `/projects/${createdId}`, {
      token: PM_JWT,
      body: {
        projectName: 'Ubah oleh PM Ditolak',
        startDate: '2026-12-01',
        targetEndDate: '2027-03-01',
        documentsComplete: true,
        poReceived: false
      }
    });
    const docBadBody = await callApi(baseUrl, 'PATCH', `/projects/${createdId}/documents-status`, {
      token: AM_JWT,
      body: {}
    });
    const docAmOk = await callApi(baseUrl, 'PATCH', `/projects/${createdId}/documents-status`, {
      token: AM_JWT,
      body: { documentsComplete: true, poReceived: false }
    });
    assert.strictEqual(putPmForbid.status, 403);
    assert.strictEqual(docBadBody.status, 400);
    assert.strictEqual(docAmOk.status, 200);
    assert.strictEqual(docAmOk.body.data.documentsComplete, true);
    assert.strictEqual(docAmOk.body.data.poReceived, false);
    contracts.push({ id: 'CT-05', endpoint: 'PUT /projects/{id} & PATCH /documents-status', ok: '200 (WI-01=true, poReceived=false)', fail: '400 (body kosong), 403 (PM ubah draf)', status: 'LULUS' });
    rbacMatrix.push({ fitur: 'FM-03 (WI-01 & PO)', diizinkan: 'AM -> 200 OK', ditolak: 'PM ubah draf -> 403 FORBIDDEN_ROLE', hasil: 'LULUS' });

    // CT-06: Handover, Reject, & Approve (FM-04)
    const hoPmForbid = await callApi(baseUrl, 'POST', `/projects/${createdId}/handover`, { token: PM_JWT });
    const hoAmOk = await callApi(baseUrl, 'POST', `/projects/${createdId}/handover`, { token: AM_JWT });
    const rejShort = await callApi(baseUrl, 'POST', `/projects/${createdId}/reject`, {
      token: PM_JWT,
      body: { rejectionNotes: 'Terlalu singkat' }
    });
    const rejOk = await callApi(baseUrl, 'POST', `/projects/${createdId}/reject`, {
      token: PM_JWT,
      body: { rejectionNotes: 'Mohon lengkapi lampiran rincian jadwal implementasi klien.' }
    });
    const hoAmRetry = await callApi(baseUrl, 'POST', `/projects/${createdId}/handover`, { token: AM_JWT });
    const appAmForbid = await callApi(baseUrl, 'POST', `/projects/${createdId}/approve`, { token: AM_JWT });
    const appPmOk = await callApi(baseUrl, 'POST', `/projects/${createdId}/approve`, { token: PM_JWT });

    assert.strictEqual(hoPmForbid.status, 403);
    assert.strictEqual(hoAmOk.status, 200);
    assert.strictEqual(rejShort.status, 400);
    assert.strictEqual(rejOk.status, 200);
    assert.strictEqual(rejOk.body.data.status, 'REVISI_HANDOVER');
    assert.strictEqual(hoAmRetry.status, 200);
    assert.strictEqual(appAmForbid.status, 403);
    assert.strictEqual(appPmOk.status, 200);
    assert.strictEqual(appPmOk.body.data.status, 'REGISTERED');
    assert.ok(/^\d{6}$/.test(appPmOk.body.data.canonicalCode));
    contracts.push({ id: 'CT-06', endpoint: 'POST /handover, /reject, /approve', ok: `200 (REGISTERED kode ${appPmOk.body.data.canonicalCode})`, fail: '400 (<20 kar), 403 (salah peran), 409', status: 'LULUS' });
    rbacMatrix.push({ fitur: 'FM-04 (Handover & Approve)', diizinkan: 'AM handover -> 200; PM reject/approve -> 200', ditolak: 'PM handover -> 403; AM approve -> 403', hasil: 'LULUS' });

    // CT-07: Unduh PDF Project Charter (FM-05)
    const pdfOk = await callApi(baseUrl, 'GET', `/projects/${SEED_REGISTERED}/charter`, { token: PM_JWT, raw: true });
    const pdfDraft = await callApi(baseUrl, 'GET', `/projects/${SEED_DRAFT}/charter`, { token: AM_JWT });
    assert.strictEqual(pdfOk.status, 200);
    assert.ok(pdfOk.contentType.includes('application/pdf'));
    assert.strictEqual(pdfOk.buffer.slice(0, 8).toString('utf8'), '%PDF-1.4');
    assert.ok([400, 409].includes(pdfDraft.status));
    contracts.push({ id: 'CT-07', endpoint: 'GET /projects/{id}/charter', ok: '200 (application/pdf %PDF-1.4)', fail: `401, 404, ${pdfDraft.status} (belum REGISTERED)`, status: 'LULUS' });

    // CT-08: Hapus Draf & Jejak Audit Immutable (FM-05 & FM-06)
    const delPmForbid = await callApi(baseUrl, 'DELETE', `/projects/${SEED_DRAFT}`, { token: PM_JWT });
    const delRegForbid = await callApi(baseUrl, 'DELETE', `/projects/${SEED_REGISTERED}`, { token: AM_JWT });
    const delDraftOk = await callApi(baseUrl, 'DELETE', `/projects/${SEED_DRAFT}`, { token: AM_JWT });
    const auditGet = await callApi(baseUrl, 'GET', '/audit-logs?limit=5', { token: AM_JWT });
    const firstEventId = auditGet.body.data[0].eventId;
    const auditPut = await callApi(baseUrl, 'PUT', `/audit-logs/${firstEventId}`, { token: AM_JWT, body: { reason: 'ubah' } });
    const auditDel = await callApi(baseUrl, 'DELETE', `/audit-logs/${firstEventId}`, { token: AM_JWT });

    assert.strictEqual(delPmForbid.status, 403);
    assert.strictEqual(delRegForbid.status, 400);
    assert.strictEqual(delDraftOk.status, 200);
    assert.strictEqual(auditGet.status, 200);
    assert.strictEqual(auditPut.status, 403);
    assert.strictEqual(auditPut.body.code, 'AUDIT_LOG_IMMUTABLE');
    assert.strictEqual(auditDel.status, 403);
    contracts.push({ id: 'CT-08', endpoint: 'DELETE /projects/{id} & /audit-logs', ok: '200 (hapus DRAFT & baca audit)', fail: '400 (non-DRAFT), 403 (PM / IMMUTABLE)', status: 'LULUS' });
    rbacMatrix.push({ fitur: 'FM-05 & FM-06 (Audit & Hapus)', diizinkan: 'AM hapus DRAFT -> 200; Baca audit -> 200', ditolak: 'PM hapus -> 403; PUT/DELETE audit -> 403', hasil: 'LULUS' });

    console.log('--- RINGKASAN UJI KONTRAK API (CT-01 s.d. CT-08) ---');
    console.table(contracts);

    console.log('\n--- MATRIKS PEMERIKSAAN HAK AKSES (RBAC) ---');
    console.table(rbacMatrix);
  } finally {
    await stopServer(server);
    execSync('node scripts/seed.js --reset', { cwd: rootDir, stdio: 'inherit' });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Uji kontrak gagal:', err);
  process.exit(1);
});
