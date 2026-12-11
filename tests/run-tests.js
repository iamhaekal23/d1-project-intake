// tests/run-tests.js - Pengujian Otomatis Aturan Bisnis (BR-01..BR-03), Audit (AU-01..AU-06), & Keamanan JWT (BUG-INT-08)
const assert = require('assert');
const http = require('http');
const { execSync } = require('child_process');
const path = require('path');
const jwt = require('jsonwebtoken');

const app = require('../server');
const prisma = require('../src/prisma');
const { isDemoTokensAllowed } = require('../src/middleware/authContext');

const JWT_SECRET = process.env.JWT_SECRET || 'ganti-dengan-rahasia-acak-minimal-32-karakter';

const SEED_PROJ_REGISTERED = '01924b1e-7f32-7a81-9b12-45e8a1234567';
const SEED_PROJ_REVIEW = '01924b1e-7f32-7a81-9b12-45e8a1234002';
const SEED_PROJ_DRAFT = '01924b1e-7f32-7a81-9b12-45e8a1234004';

const results = [];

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

async function apiCall(baseUrl, method, endpoint, { token, headers = {}, body } = {}) {
  const reqHeaders = {
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers
  };

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const data = await res.json().catch(() => ({}));
  return {
    status: res.status,
    correlationId: res.headers.get('x-correlation-id'),
    serviceVersion: res.headers.get('x-service-version'),
    body: data
  };
}

function assertEightAuditElements(audit, label) {
  assert.ok(audit, `${label}: objek audit harus ada`);
  assert.ok(audit.eventId, `${label}: eventId wajib ada`);
  assert.ok(/\+07:00$/.test(audit.timestamp), `${label}: timestamp harus ISO 8601 WIB (+07:00), aktual=${audit.timestamp}`);
  assert.ok(audit.actor && audit.actor.userId && audit.actor.role, `${label}: actor (userId & role) wajib ada`);
  assert.ok(audit.action && audit.entityType && audit.objectId, `${label}: action, entityType, & objectId wajib ada`);
  assert.ok('before' in audit && 'after' in audit, `${label}: field before & after wajib ada`);
  assert.ok(audit.outcome && audit.reason, `${label}: outcome & reason wajib ada`);
  assert.ok(audit.correlationId, `${label}: correlationId wajib ada`);
  assert.ok(audit.service && audit.service.name && audit.service.version, `${label}: service name & version wajib ada`);
}

async function runCase(id, rule, type, fn) {
  try {
    const note = await fn();
    results.push({ id, rule, type, status: 'LULUS', note: note || 'Sesuai kontrak' });
    console.log(`[LULUS] ${id} (${rule} - ${type}): ${note || 'OK'}`);
  } catch (err) {
    results.push({ id, rule, type, status: 'GAGAL', note: err.message });
    console.error(`[GAGAL] ${id} (${rule} - ${type}): ${err.message}`);
  }
}

async function main() {
  console.log('==================================================================');
  console.log('PENGUJIAN OTOMATIS — MODUL D-1 PROJECT INTAKE (POSTGRESQL + JWT)');
  console.log('==================================================================');

  console.log('\n[Setup] Mereset basis data uji via scripts/seed.js --reset...');
  execSync('node scripts/seed.js --reset', {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit'
  });

  let { server, baseUrl } = await startServer();
  console.log(`[Setup] Server uji aktif sementara di ${baseUrl}\n`);

  // Verifikasi pemisahan Login F-1 Strict (bebas silent fallback 200 saat sandi salah/luring)
  const strictF1Check = await apiCall(baseUrl, 'POST', '/auth/login', {
    body: {
      emailOrUsername: 'account.manager',
      password: 'PasswordSalahUji123',
      strictF1: true
    }
  });
  assert.notStrictEqual(strictF1Check.status, 200, 'Login strictF1 dengan sandi salah/luring tidak boleh jatuh ke fallback 200');
  console.log(`[Auth] Cek pemisahan Login F-1 Strict: HTTP ${strictF1Check.status} (${strictF1Check.body.code || 'REJECTED'})`);

  // Buat JWT HS256 sah selaras kontrak F-1 untuk akun AM & PM aktif
  const AM_TOKEN = jwt.sign(
    {
      accountId: '01929b4a-d456-72aa-8c67-5f6a708192a3',
      employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a97',
      username: 'account.manager',
      name: 'Account Manager',
      email: 'account.manager@anaheimnimbus.co.id',
      roleCode: 'AM'
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: 3600 }
  );

  const PM_TOKEN = jwt.sign(
    {
      accountId: '01929b4a-e567-73bb-8c78-6a7b8c9d0e14',
      employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a98',
      username: 'pm.uji',
      name: 'PM Uji',
      email: 'pm.uji@anaheimnimbus.co.id',
      roleCode: 'PM'
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: 3600 }
  );

  console.log(`[Auth] JWT HS256 AM tersamar: ${AM_TOKEN.slice(0, 14)}...`);
  console.log(`[Auth] JWT HS256 PM tersamar: ${PM_TOKEN.slice(0, 14)}...\n`);

  // --------------------------------------------------------------------------
  // 0. PENGUJIAN KEAMANAN JWT (BUG-INT-08) & HEALTH CHECK
  // --------------------------------------------------------------------------
  await runCase('SEC-01', 'BUG-INT-08', 'Verifikasi Tanda Tangan JWT & Kunci Demo', async () => {
    const health = await apiCall(baseUrl, 'GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.database, 'connected');

    const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhY2NvdW50SWQiOiJwYWxzdSIsInJvbGVDb2RlIjoiUE0ifQ.abc';
    const rFake = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REGISTERED}`, { token: fakeJwt });
    assert.strictEqual(rFake.status, 401);

    const expiredJwt = jwt.sign(
      { accountId: '01929b4a-d456-72aa-8c67-5f6a708192a3', roleCode: 'AM' },
      JWT_SECRET,
      { algorithm: 'HS256', expiresIn: -10 }
    );
    const rExp = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REGISTERED}`, { token: expiredJwt });
    assert.strictEqual(rExp.status, 401);

    if (!isDemoTokensAllowed()) {
      const rStatic = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REGISTERED}`, { token: 'token-coo' });
      assert.strictEqual(rStatic.status, 401);

      const rDemoSwitch = await apiCall(baseUrl, 'POST', '/auth/demo-switch', { body: { role: 'AM' } });
      assert.strictEqual(rDemoSwitch.status, 403);
    }

    const rValid = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REGISTERED}`, { token: AM_TOKEN });
    assert.strictEqual(rValid.status, 200);
    return `Health=200 (DB connected), JWT palsu=401, expired=401, token-coo/demo terkunci, JWT sah=200`;
  });

  // --------------------------------------------------------------------------
  // 1. PENGUJIAN BR-01: Validasi Draf & Jadwal Proyek (TC-01 s.d. TC-03)
  // --------------------------------------------------------------------------
  await runCase('TC-01', 'BR-01', 'Berhasil', async () => {
    const res = await apiCall(baseUrl, 'POST', '/projects', {
      token: AM_TOKEN,
      body: {
        projectName: 'Sistem Audit Proyek D1',
        clientId: 'CLI-001',
        clientName: 'PT Maju Jaya',
        pmEmployeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01',
        pmName: 'Sandy Walsh',
        startDate: '2026-12-01',
        targetEndDate: '2027-03-01',
        indicativeValue: 500000000
      }
    });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.status, 'DRAFT');
    assert.strictEqual(res.body.data.canonicalCode, null);
    assert.ok(res.body.eventId && res.correlationId);
    return `HTTP 201, status=DRAFT, eventId=${res.body.eventId}, corrId=${res.correlationId}`;
  });

  await runCase('TC-02', 'BR-01', 'Ditolak', async () => {
    const rDate = await apiCall(baseUrl, 'POST', '/projects', {
      token: AM_TOKEN,
      body: {
        projectName: 'Proyek Tanggal Terbalik',
        clientId: 'CLI-001',
        startDate: '2026-12-10',
        targetEndDate: '2026-12-01'
      }
    });
    assert.strictEqual(rDate.status, 400);
    assert.strictEqual(rDate.body.code, 'VALIDATION_ERROR');

    const rName = await apiCall(baseUrl, 'POST', '/projects', {
      token: AM_TOKEN,
      body: {
        projectName: 'ABC1',
        clientId: 'CLI-001',
        startDate: '2026-12-01',
        targetEndDate: '2026-12-10'
      }
    });
    assert.strictEqual(rName.status, 400);

    const rRole = await apiCall(baseUrl, 'POST', '/projects', {
      token: PM_TOKEN,
      body: {
        projectName: 'Percobaan PM Buat Draf',
        clientId: 'CLI-001',
        startDate: '2026-12-01',
        targetEndDate: '2026-12-10'
      }
    });
    assert.strictEqual(rRole.status, 403);
    assert.strictEqual(rRole.body.code, 'FORBIDDEN_ROLE');

    return `Tanggal terbalik=400, nama 4 kar=400, peran PM=403 (corrId=${rRole.correlationId})`;
  });

  await runCase('TC-03', 'BR-01', 'Batas', async () => {
    const res = await apiCall(baseUrl, 'POST', '/projects', {
      token: AM_TOKEN,
      body: {
        projectName: 'Proy5',
        clientId: 'CLI-001',
        startDate: '2026-12-01',
        targetEndDate: '2026-12-01',
        indicativeValue: 0
      }
    });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.projectName, 'Proy5');
    assert.strictEqual(res.body.data.startDate, res.body.data.targetEndDate);
    return `HTTP 201 diterima pada batas tepat 5 karakter & tanggal mulai=selesai`;
  });

  // --------------------------------------------------------------------------
  // 2. PENGUJIAN AU-05 (ROLLBACK), BR-02 (TC-04..TC-06), & AU-01/02/03/06
  // --------------------------------------------------------------------------
  await runCase('AU-05', 'AUDIT', 'Rollback Gagal Audit', async () => {
    const failRes = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/approve`, {
      token: PM_TOKEN,
      headers: { 'X-Simulate-Audit-Failure': 'true' },
      body: { poReceived: true }
    });
    assert.strictEqual(failRes.status, 503);
    assert.strictEqual(failRes.body.code, 'AUDIT_WRITE_FAILED');
    assert.strictEqual(failRes.body.rolledBack, true);

    const afterCheck = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REVIEW}`, {
      token: PM_TOKEN
    });
    assert.strictEqual(afterCheck.status, 200);
    assert.strictEqual(afterCheck.body.status, 'UNDER_REVIEW');
    assert.strictEqual(afterCheck.body.canonicalCode, null);
    return `HTTP 503 rolledBack=true; state proyek tetap UNDER_REVIEW & kode tetap null`;
  });

  await runCase('TC-05', 'BR-02', 'Ditolak', async () => {
    const rRole = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/approve`, {
      token: AM_TOKEN,
      body: {}
    });
    assert.strictEqual(rRole.status, 403);
    assert.strictEqual(rRole.body.code, 'FORBIDDEN_ROLE');

    const rShort = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/reject`, {
      token: PM_TOKEN,
      body: { notes: 'Kurang KAK' }
    });
    assert.strictEqual(rShort.status, 400);
    assert.strictEqual(rShort.body.code, 'VALIDATION_ERROR');
    return `AM approve=403, PM reject 10 kar=400 (corrId=${rRole.correlationId})`;
  });

  await runCase('AU-03', 'AUDIT', 'Penolakan Tanpa Audit Sukses Palsu', async () => {
    const checkProj = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REVIEW}`, {
      token: PM_TOKEN
    });
    assert.strictEqual(checkProj.body.status, 'UNDER_REVIEW');

    const logsRes = await apiCall(baseUrl, 'GET', `/audit-logs?objectId=${SEED_PROJ_REVIEW}&limit=10`, {
      token: PM_TOKEN
    });
    const fakeSuccess = logsRes.body.data.find(
      (l) => l.action === 'APPROVE_HANDOVER' && l.outcome === 'SUCCESS'
    );
    const rejectedLog = logsRes.body.data.find(
      (l) => l.action === 'APPROVE_HANDOVER' && l.outcome === 'REJECTED'
    );
    assert.strictEqual(fakeSuccess, undefined, 'Tidak boleh ada audit APPROVE_HANDOVER SUCCESS palsu');
    assert.ok(rejectedLog, 'Harus ada catatan audit REJECTED');
    assertEightAuditElements(rejectedLog, 'AU-03');
    return `Data tetap UNDER_REVIEW, tidak ada audit SUCCESS palsu, log REJECTED eventId=${rejectedLog.eventId}`;
  });

  let rejectEventId = null;
  let rejectCorrId = null;

  await runCase('TC-06', 'BR-02', 'Batas', async () => {
    const r19 = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/reject`, {
      token: PM_TOKEN,
      body: { notes: 'Revisi KAK kurang 1' }
    });
    assert.strictEqual(r19.status, 400);
    assert.strictEqual(r19.body.details.actualLength, 19);

    const r20 = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/reject`, {
      token: PM_TOKEN,
      body: { notes: 'Revisi KAK kurang 20' }
    });
    assert.strictEqual(r20.status, 200);
    assert.strictEqual(r20.body.data.status, 'REVISI_HANDOVER');
    rejectEventId = r20.body.eventId;
    rejectCorrId = r20.correlationId;
    return `19 kar=400 (ditolak), tepat 20 kar=200 -> REVISI_HANDOVER (eventId=${rejectEventId})`;
  });

  await runCase('AU-02', 'AUDIT', 'Perubahan Penting 2 (REJECT_HANDOVER)', async () => {
    const auditRes = await apiCall(baseUrl, 'GET', `/audit-logs/${rejectEventId}`, {
      token: PM_TOKEN
    });
    assert.strictEqual(auditRes.status, 200);
    const ev = auditRes.body.data;
    assertEightAuditElements(ev, 'AU-02');
    assert.strictEqual(ev.action, 'REJECT_HANDOVER');
    assert.strictEqual(ev.outcome, 'SUCCESS');
    assert.strictEqual(ev.correlationId, rejectCorrId);
    assert.strictEqual(ev.before.status, 'UNDER_REVIEW');
    assert.strictEqual(ev.after.status, 'REVISI_HANDOVER');
    return `eventId=${ev.eventId}, corrId=${ev.correlationId}, UNDER_REVIEW -> REVISI_HANDOVER`;
  });

  // Kembalikan proyek 4002 ke UNDER_REVIEW oleh AM untuk uji TC-04, AU-01, & AU-06
  const reHandover = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/handover`, {
    token: AM_TOKEN,
    body: { notes: 'KAK telah dilengkapi sesuai catatan revisi PM' }
  });
  assert.strictEqual(reHandover.status, 200);
  assert.strictEqual(reHandover.body.data.status, 'UNDER_REVIEW');

  let approveEventId = null;
  let approveCorrId = null;
  let approvedCode = null;
  const APPROVE_IDEM_KEY = 'test-approve-4002-idem-01';

  await runCase('TC-04', 'BR-02', 'Berhasil', async () => {
    const res = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/approve`, {
      token: PM_TOKEN,
      headers: { 'Idempotency-Key': APPROVE_IDEM_KEY },
      body: { poReceived: true }
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.status, 'REGISTERED');
    assert.ok(/^\d{6}$/.test(res.body.data.canonicalCode), 'Kode kanonis harus format YYYYXX (6 digit)');
    assert.strictEqual(res.body.data.poReceived, true);
    assert.strictEqual(res.body.idempotentReplay, false);
    approveEventId = res.body.eventId;
    approveCorrId = res.correlationId;
    approvedCode = res.body.data.canonicalCode;
    return `HTTP 200 -> REGISTERED, kode=${approvedCode}, poReceived=true, eventId=${approveEventId}`;
  });

  await runCase('AU-01', 'AUDIT', 'Perubahan Penting 1 (APPROVE_HANDOVER)', async () => {
    const auditRes = await apiCall(baseUrl, 'GET', `/audit-logs/${approveEventId}`, {
      token: PM_TOKEN
    });
    assert.strictEqual(auditRes.status, 200);
    const ev = auditRes.body.data;
    assertEightAuditElements(ev, 'AU-01');
    assert.strictEqual(ev.action, 'APPROVE_HANDOVER');
    assert.strictEqual(ev.outcome, 'SUCCESS');
    assert.strictEqual(ev.correlationId, approveCorrId);
    assert.strictEqual(ev.before.status, 'UNDER_REVIEW');
    assert.strictEqual(ev.after.status, 'REGISTERED');
    assert.strictEqual(ev.after.canonicalCode, approvedCode);
    return `eventId=${ev.eventId}, corrId=${ev.correlationId}, UNDER_REVIEW -> REGISTERED (${approvedCode})`;
  });

  await runCase('AU-06', 'AUDIT', 'Uji Retry Idempotency-Key', async () => {
    const retryRes = await apiCall(baseUrl, 'POST', `/projects/${SEED_PROJ_REVIEW}/approve`, {
      token: PM_TOKEN,
      headers: { 'Idempotency-Key': APPROVE_IDEM_KEY },
      body: { poReceived: true }
    });
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.body.idempotentReplay, true);
    assert.strictEqual(retryRes.body.originalEventId, approveEventId);
    assert.strictEqual(retryRes.body.data.canonicalCode, approvedCode);

    const logsRes = await apiCall(baseUrl, 'GET', `/audit-logs?objectId=${SEED_PROJ_REVIEW}&action=APPROVE_HANDOVER_RETRY`, {
      token: PM_TOKEN
    });
    assert.ok(logsRes.body.data.length >= 1, 'Percobaan ulang harus tercatat di audit');
    assert.strictEqual(logsRes.body.data[0].outcome, 'IDEMPOTENT_REPLAY');
    return `idempotentReplay=true, kode tetap ${approvedCode}, log RETRY eventId=${logsRes.body.data[0].eventId}`;
  });

  // --------------------------------------------------------------------------
  // 3. PENGUJIAN BR-03: Proteksi Hapus Draf & API Kanonis (TC-07 s.d. TC-09)
  // --------------------------------------------------------------------------
  await runCase('TC-08', 'BR-03', 'Ditolak', async () => {
    const rNoToken = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_REGISTERED}`);
    assert.strictEqual(rNoToken.status, 401);

    const rBadUuid = await apiCall(baseUrl, 'GET', '/projects/bukan-uuid-valid', { token: AM_TOKEN });
    assert.strictEqual(rBadUuid.status, 400);
    assert.strictEqual(rBadUuid.body.code, 'INVALID_PROJECT_ID_FORMAT');

    const rPmDel = await apiCall(baseUrl, 'DELETE', `/projects/${SEED_PROJ_DRAFT}`, { token: PM_TOKEN });
    assert.strictEqual(rPmDel.status, 403);
    assert.strictEqual(rPmDel.body.code, 'FORBIDDEN_ROLE');

    const rRegDel = await apiCall(baseUrl, 'DELETE', `/projects/${SEED_PROJ_REGISTERED}`, { token: AM_TOKEN });
    assert.strictEqual(rRegDel.status, 400);
    assert.strictEqual(rRegDel.body.code, 'CANNOT_DELETE_ACTIVE_PROJECT');

    return `Tanpa token=401, non-UUID=400, PM hapus=403, hapus REGISTERED=400`;
  });

  await runCase('TC-09', 'BR-03', 'Batas', async () => {
    const created = await apiCall(baseUrl, 'POST', '/projects', {
      token: AM_TOKEN,
      body: {
        projectName: 'Uji Batas Transisi Hapus',
        clientId: 'CLI-001',
        startDate: '2026-12-01',
        targetEndDate: '2026-12-20'
      }
    });
    assert.strictEqual(created.status, 201);
    const boundaryId = created.body.data.projectId;

    const ho = await apiCall(baseUrl, 'POST', `/projects/${boundaryId}/handover`, {
      token: AM_TOKEN,
      body: {}
    });
    assert.strictEqual(ho.status, 200);
    assert.strictEqual(ho.body.data.status, 'UNDER_REVIEW');

    const delAfterHo = await apiCall(baseUrl, 'DELETE', `/projects/${boundaryId}`, {
      token: AM_TOKEN
    });
    assert.strictEqual(delAfterHo.status, 400);
    assert.strictEqual(delAfterHo.body.code, 'CANNOT_DELETE_ACTIVE_PROJECT');
    return `Tepat setelah status berpindah DRAFT -> UNDER_REVIEW, DELETE ditolak 400`;
  });

  await runCase('TC-07', 'BR-03', 'Berhasil', async () => {
    const delRes = await apiCall(baseUrl, 'DELETE', `/projects/${SEED_PROJ_DRAFT}`, {
      token: AM_TOKEN
    });
    assert.strictEqual(delRes.status, 200);
    assert.ok(delRes.body.eventId);

    const checkGone = await apiCall(baseUrl, 'GET', `/projects/${SEED_PROJ_DRAFT}`, {
      token: AM_TOKEN
    });
    assert.strictEqual(checkGone.status, 404);

    const auditLogs = await apiCall(baseUrl, 'GET', `/audit-logs?objectId=${SEED_PROJ_DRAFT}&limit=10`, {
      token: AM_TOKEN
    });
    const delLog = auditLogs.body.data.find((l) => l.action === 'DELETE_DRAFT' && l.outcome === 'SUCCESS');
    const createLog = auditLogs.body.data.find((l) => l.action === 'CREATE_DRAFT');
    assert.ok(delLog && createLog, 'Jejak audit lama dan DELETE_DRAFT harus tetap tersimpan');
    assertEightAuditElements(delLog, 'TC-07 DELETE_DRAFT');
    assert.strictEqual(delLog.before.status, 'DRAFT');
    assert.strictEqual(delLog.after, null);
    return `HTTP 200 draf terhapus (GET=404), jejak audit CREATE_DRAFT & DELETE_DRAFT tetap utuh (eventId=${delLog.eventId})`;
  });

  // --------------------------------------------------------------------------
  // 4. PENGUJIAN AU-04: Ketahanan Pasca-Restart & Proteksi Immutable Audit
  // --------------------------------------------------------------------------
  await runCase('AU-04', 'AUDIT', 'Restart & Proteksi Immutable', async () => {
    await stopServer(server);
    const restarted = await startServer();
    server = restarted.server;
    baseUrl = restarted.baseUrl;

    const readAfterRestart = await apiCall(baseUrl, 'GET', `/audit-logs/${approveEventId}`, {
      token: PM_TOKEN
    });
    assert.strictEqual(readAfterRestart.status, 200);
    assert.strictEqual(readAfterRestart.body.data.eventId, approveEventId);

    const putAudit = await apiCall(baseUrl, 'PUT', `/audit-logs/${approveEventId}`, {
      token: AM_TOKEN,
      body: { reason: 'Coba ubah paksa' }
    });
    assert.strictEqual(putAudit.status, 403);
    assert.strictEqual(putAudit.body.code, 'AUDIT_LOG_IMMUTABLE');

    const delAudit = await apiCall(baseUrl, 'DELETE', `/audit-logs/${approveEventId}`, {
      token: AM_TOKEN
    });
    assert.strictEqual(delAudit.status, 403);
    assert.strictEqual(delAudit.body.code, 'AUDIT_LOG_IMMUTABLE');

    return `Audit ${approveEventId} tetap terbaca pasca-restart; PUT/DELETE audit ditolak 403 AUDIT_LOG_IMMUTABLE`;
  });

  await stopServer(server);
  await prisma.$disconnect();

  const passed = results.filter((r) => r.status === 'LULUS').length;
  const failed = results.filter((r) => r.status === 'GAGAL').length;

  console.log('\n==================================================================');
  console.log(`REKAP PENGUJIAN: Total ${results.length} | Lulus ${passed} | Gagal ${failed}`);
  console.log('==================================================================');
  console.log('Catatan: Jalankan "node scripts/seed.js --reset" untuk mengembalikan 4 proyek awal yang bersih.');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error('Galat fatal saat menjalankan skrip uji:', err);
  await prisma.$disconnect();
  process.exit(1);
});