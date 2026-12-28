// src/mockService.js
const express = require('express');
const router = express.Router();
const prisma = require('./prisma');
const asyncHandler = require('./asyncHandler');
const { encodeDemoToken, normalizeRole, isDemoTokensAllowed } = require('./middleware/authContext');

function normalizeBaseUrl(rawUrl, fallbackUrl) {
  return String(rawUrl || fallbackUrl).trim().replace(/\/+$/, '');
}

// Basis URL Layanan Hulu dari variabel lingkungan (siap diarahkan ke URL publik SnapDeploy/Cloud)
const F1_BASE = normalizeBaseUrl(process.env.F1_API_URL, 'http://localhost:4100');
const F2_BASE = normalizeBaseUrl(process.env.F2_API_URL, 'http://localhost:8080');
const F6_BASE = normalizeBaseUrl(process.env.F6_API_URL, 'http://localhost:8000');

// Timeout hulu lebih longgar (default 15 detik) agar tahan cold start layanan cloud
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS) || 15000;

async function fetchWithTimeout(resource, options = {}, timeout = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(resource, {
      ...options,
      signal: controller.signal
    });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
}

function extractBearerJwt(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  // JWT F-1 memiliki format 3 segmen dipisahkan titik
  return token.split('.').length === 3 ? token : null;
}

// ============================================================================
// DATA FALLBACK LOKAL D1 (SINKRON ID F-1, F-2, & F-6 SAAT LAYANAN HULU LURING)
// ============================================================================

const FALLBACK_AM_USER = {
  akunId: '01929b4a-d456-72aa-8c67-5f6a708192a3',
  employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a97',
  namaLengkap: 'Account Manager',
  email: 'account.manager@anaheimnimbus.co.id',
  peran: 'AM',
  roleCode: 'AM'
};

const FALLBACK_EMPLOYEES = [
  {
    employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01',
    nomorPegawai: 'SDM-2026-001',
    namaLengkap: 'Sandy Walsh',
    jabatanId: '01929b4a-83a1-7d55-8b12-9f7c2e4a6b10',
    namaJabatan: 'Project Manager',
    statusKerja: 'Karyawan'
  }
];

const FALLBACK_CLIENTS = [
  { clientId: 'CLI-001', code: 'CLI-001', name: 'PT Maju Jaya', status: 'active' },
  { clientId: 'CLI-002', code: 'CLI-002', name: 'CV Sinar Abadi', status: 'active' },
  { clientId: 'CLI-003', code: 'CLI-003', name: 'PT Nusantara Tech', status: 'active' }
];

// ============================================================================
// 1A. ROUTE ADAPTER F1: LOGIN AUTENTIKASI NYATA (JWT F-1)
// ============================================================================
router.post('/auth/login', asyncHandler(async (req, res) => {
  const { email, password, emailOrUsername, strictF1 } = req.body || {};
  const usernameOrEmail = String(emailOrUsername || email || '').trim();

  if (!usernameOrEmail || !password) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'emailOrUsername dan password wajib diisi untuk login layanan F-1.',
      correlationId: req.correlationId
    });
  }

  try {
    const extRes = await fetchWithTimeout(`${F1_BASE}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Correlation-Id': req.correlationId,
        'X-Request-Id': req.correlationId
      },
      body: JSON.stringify({
        emailOrUsername: usernameOrEmail,
        password
      })
    });

    const data = await extRes.json().catch(() => ({}));

    if (extRes.ok) {
      console.log(`[D1 Integrasi] ✓ Login sukses via peladen F-1 nyata (${usernameOrEmail}) [${req.correlationId}]`);

      const accountObj = data.account || {};
      let displayName = (accountObj.name || data.username || usernameOrEmail)
        .replace(/\s*\(Demo\)\s*/gi, '')
        .trim();
      if (usernameOrEmail.includes('account.manager') || usernameOrEmail.includes('accountmanager')) {
        displayName = 'Account Manager';
      } else if (usernameOrEmail.includes('pm.uji')) {
        displayName = 'PM Uji';
      }

      const rawRole = accountObj.roleCode || data.roleCode || 'AM';
      const mappedRole = normalizeRole(rawRole);

      return res.status(200).json({
        token: data.accessToken,
        accessToken: data.accessToken,
        tokenType: data.tokenType || 'Bearer',
        expiresIn: data.expiresIn || 3600,
        authMode: 'F1_LIVE_API',
        isDemo: false,
        source: 'F1_LIVE_API',
        user: {
          akunId: accountObj.accountId || data.accountId,
          employeeId: accountObj.employeeId || data.employeeId || null,
          namaLengkap: displayName,
          email: accountObj.email || data.email || usernameOrEmail,
          peran: mappedRole,
          roleCode: rawRole
        },
        correlationId: req.correlationId
      });
    }

    // F-1 mengembalikan 5xx (misal 503 Container is Sleeping / cold start SnapDeploy)
    if (extRes.status >= 500) {
      console.warn(`[D1 Integrasi] ✕ Server F-1 belum siap / cold start - HTTP ${extRes.status} [${req.correlationId}]`);
      if (strictF1 === true || !isDemoTokensAllowed()) {
        return res.status(503).json({
          code: 'F1_SERVICE_UNAVAILABLE',
          message: `Layanan autentikasi F-1 (${F1_BASE}) sedang tidak tersedia atau sedang cold start (HTTP ${extRes.status}).`,
          upstreamStatus: extRes.status,
          source: 'F1_LIVE_API',
          correlationId: req.correlationId
        });
      }
      throw new Error(`F-1 mengembalikan HTTP ${extRes.status}`);
    }

    // F-1 ONLINE tetapi menolak kredensial (401/403/400): JANGAN jatuh ke fallback demo!
    console.warn(`[D1 Integrasi] ✕ F-1 menolak login (${usernameOrEmail}) - HTTP ${extRes.status} [${req.correlationId}]`);
    return res.status(extRes.status).json({
      code: data.code || 'F1_AUTH_REJECTED',
      message: data.message || 'Kredensial ditolak oleh layanan autentikasi F-1.',
      upstreamStatus: extRes.status,
      authMode: 'F1_LIVE_API',
      source: 'F1_LIVE_API',
      correlationId: req.correlationId
    });
  } catch (err) {
    console.warn(`[D1 Integrasi] Server F-1 tidak terjangkau (${err.message}).`);
    if (strictF1 === true || !isDemoTokensAllowed()) {
      return res.status(503).json({
        code: 'F1_SERVICE_UNAVAILABLE',
        message: `Layanan autentikasi F-1 (${F1_BASE}) sedang tidak dapat dihubungi.`,
        correlationId: req.correlationId
      });
    }
  }

  // Fallback lokal hanya ketika F-1 offline DAN ALLOW_DEMO_TOKENS=true
  const fallbackToken = encodeDemoToken(FALLBACK_AM_USER);
  return res.status(200).json({
    token: fallbackToken,
    accessToken: fallbackToken,
    tokenType: 'Bearer',
    expiresIn: 3600,
    authMode: 'LOCAL_FALLBACK_D1',
    isDemo: true,
    source: 'LOCAL_FALLBACK_D1',
    warning: 'Peladen F-1 sedang luring; sesi berjalan pada Mode Fallback Lokal D-1.',
    user: FALLBACK_AM_USER,
    correlationId: req.correlationId
  });
}));

// ============================================================================
// 1B. ROUTE KHUSUS SWITCH AKUN DEMO LOKAL (HANYA AKTIF JIKA ALLOW_DEMO_TOKENS=true)
// ============================================================================
router.post('/auth/demo-switch', asyncHandler(async (req, res) => {
  if (!isDemoTokensAllowed()) {
    return res.status(403).json({
      code: 'DEMO_MODE_DISABLED',
      message: 'Mode demo lokal dinonaktifkan. Silakan login menggunakan akun layanan F-1.',
      correlationId: req.correlationId
    });
  }

  const { role = 'AM', akunId, employeeId, namaLengkap, email } = req.body || {};
  const normalized = normalizeRole(role);

  if (!['AM', 'PM'].includes(normalized)) {
    return res.status(400).json({
      code: 'INVALID_DEMO_ROLE',
      message: 'Peran demo yang didukung hanya AM atau PM.',
      correlationId: req.correlationId
    });
  }

  let demoUser;
  if (normalized === 'AM') {
    demoUser = {
      ...FALLBACK_AM_USER,
      akunId: akunId || FALLBACK_AM_USER.akunId,
      namaLengkap: namaLengkap || FALLBACK_AM_USER.namaLengkap,
      email: email || FALLBACK_AM_USER.email,
      peran: 'AM',
      roleCode: 'AM'
    };
  } else {
    const matchedPm =
      FALLBACK_EMPLOYEES.find(e => e.employeeId === employeeId || e.namaLengkap === namaLengkap) ||
      FALLBACK_EMPLOYEES[0];
    demoUser = {
      akunId: akunId || employeeId || matchedPm.employeeId,
      employeeId: employeeId || matchedPm.employeeId,
      namaLengkap: namaLengkap || matchedPm.namaLengkap,
      email: email || `${(namaLengkap || matchedPm.namaLengkap).toLowerCase().replace(/\s+/g, '.')}@anaheim.local`,
      peran: 'PM',
      roleCode: 'PM'
    };
  }

  const demoToken = encodeDemoToken(demoUser);
  console.log(`[D1 Demo Switch] Beralih ke akun demo lokal: ${demoUser.peran} (${demoUser.namaLengkap}) [${req.correlationId}]`);

  return res.status(200).json({
    token: demoToken,
    accessToken: demoToken,
    tokenType: 'Bearer',
    expiresIn: 3600,
    authMode: 'DEMO_LOCAL',
    isDemo: true,
    source: 'DEMO_LOCAL_D1',
    user: demoUser,
    correlationId: req.correlationId
  });
}));

// ============================================================================
// 1C. CEK STATUS SESI & MODE AUTENTIKASI AKTIF
// ============================================================================
router.get('/auth/session', (req, res) => {
  return res.status(200).json({
    authenticated: Boolean(req.actor),
    authMode: req.authMode,
    isDemo: req.authMode === 'DEMO_LOCAL' || req.authMode === 'LOCAL_FALLBACK_D1',
    allowDemoTokens: isDemoTokensAllowed(),
    actor: req.actor,
    tokenMasked: req.tokenMasked,
    correlationId: req.correlationId
  });
});

// ============================================================================
// 2. ROUTE ADAPTER F2: REFERENSI SDM / PM (MENERUSKAN BEARER TOKEN JWT F-1)
// ============================================================================
const handleF2Employees = asyncHandler(async (req, res) => {
  const strictF2 = !isDemoTokensAllowed() || String(req.query.strictF2 || '').toLowerCase() === 'true';
  const jwtToken = extractBearerJwt(req);

  let upstreamStatus = null;
  let fallbackReason = null;

  try {
    const headers = {
      'Accept': 'application/json',
      'X-Correlation-Id': req.correlationId,
      'ngrok-skip-browser-warning': 'true'
    };
    if (jwtToken) {
      headers['Authorization'] = `Bearer ${jwtToken}`;
    } else if (req.headers.authorization && strictF2) {
      headers['Authorization'] = req.headers.authorization;
    }

    const extRes = await fetchWithTimeout(`${F2_BASE}/api/v1/sdm`, {
      method: 'GET',
      headers
    });

    upstreamStatus = extRes.status;
    const result = await extRes.json().catch(() => ({}));

    if (extRes.ok) {
      const rawItems = result.items || result.data || [];
      if (Array.isArray(rawItems) && rawItems.length > 0) {
        console.log(`[D1 Integrasi] ✓ Berhasil menarik ${rawItems.length} data SDM live dari F-2 [${req.correlationId}]`);
        const items = rawItems.map(emp => ({
          employeeId: emp.employeeId,
          nomorPegawai: emp.nomorPegawai || '',
          namaLengkap: emp.namaLengkap,
          jabatanId: emp.jabatanId || '',
          namaJabatan: emp.namaJabatan || emp.jabatan || 'Project Manager',
          statusKerja: emp.statusKerja || 'Karyawan'
        }));
        return res.json({
          items,
          data: items,
          total: items.length,
          source: 'F2_LIVE_API',
          upstreamStatus,
          correlationId: req.correlationId
        });
      }
      if (strictF2) {
        return res.json({
          items: [],
          data: [],
          total: 0,
          source: 'F2_LIVE_API',
          upstreamStatus,
          correlationId: req.correlationId
        });
      }
      fallbackReason = 'Server F-2 merespons 200 OK tetapi daftar SDM kosong';
    } else {
      const errMsg = result?.message || `HTTP ${extRes.status}`;
      fallbackReason = `F-2 menolak permintaan (HTTP ${extRes.status}: ${errMsg})`;
      console.warn(`[D1 Integrasi] ✕ ${fallbackReason} [${req.correlationId}]`);

      if (strictF2) {
        return res.status(extRes.status).json({
          code: 'F2_UPSTREAM_REJECTED',
          message: errMsg,
          upstreamStatus: extRes.status,
          source: 'F2_LIVE_API',
          correlationId: req.correlationId
        });
      }
    }
  } catch (err) {
    fallbackReason = `Server F-2 tidak terjangkau (${err.message})`;

    if (strictF2) {
      console.warn(`[D1 Integrasi] ✕ ${fallbackReason}. Mode strict aktif: mengembalikan 503 tanpa fallback lokal. [${req.correlationId}]`);
      return res.status(503).json({
        code: 'F2_SERVICE_UNAVAILABLE',
        message: `Layanan F-2 (${F2_BASE}) tidak dapat dihubungi.`,
        source: 'F2_LIVE_API',
        correlationId: req.correlationId
      });
    }
    console.warn(`[D1 Integrasi] ${fallbackReason}. Mengaktifkan fallback lokal.`);
  }

  return res.json({
    items: FALLBACK_EMPLOYEES,
    data: FALLBACK_EMPLOYEES,
    total: FALLBACK_EMPLOYEES.length,
    source: 'LOCAL_FALLBACK_D1',
    upstreamStatus,
    ...(fallbackReason ? { fallbackReason } : {}),
    correlationId: req.correlationId
  });
});

router.get('/referensi/sdm', handleF2Employees);
router.get('/sdm', handleF2Employees);
router.get('/employees', handleF2Employees);

// ============================================================================
// 3A. ROUTE ADAPTER F6: MASTER KLIEN (MENERUSKAN BEARER TOKEN JWT F-1)
// ============================================================================
router.get('/clients', asyncHandler(async (req, res) => {
  const strictF6 = !isDemoTokensAllowed() || String(req.query.strictF6 || '').toLowerCase() === 'true';
  const statusQuery = req.query.status || 'active';
  const jwtToken = extractBearerJwt(req);

  let standardClients = FALLBACK_CLIENTS;
  let source = 'LOCAL_FALLBACK_D1';
  let upstreamStatus = null;
  let fallbackReason = null;

  try {
    const headers = {
      'Accept': 'application/json',
      'X-Correlation-Id': req.correlationId,
      'ngrok-skip-browser-warning': 'true'
    };
    if (jwtToken) {
      headers['Authorization'] = `Bearer ${jwtToken}`;
    } else if (req.headers.authorization && strictF6) {
      headers['Authorization'] = req.headers.authorization;
    }

    const extRes = await fetchWithTimeout(
      `${F6_BASE}/api/v1/clients?status=${encodeURIComponent(statusQuery)}`,
      { method: 'GET', headers }
    );

    upstreamStatus = extRes.status;
    const result = await extRes.json().catch(() => ({}));

    if (extRes.ok) {
      const rawClients = result.data || result.items || [];
      standardClients = rawClients.map(c => ({
        f6Id: c.id || null,
        clientId: c.code || c.id || c.clientId,
        code: c.code || c.id || c.clientId,
        name: c.name || c.companyName,
        city: c.city || null,
        email: c.email || null,
        status: c.status || 'active',
        source: 'F6_CRM'
      }));
      source = 'F6_LIVE_API';
      console.log(`[D1 Integrasi] ✓ Berhasil menarik ${standardClients.length} klien live dari F-6 [${req.correlationId}]`);
    } else {
      const errMsg = result?.error?.message || result?.message || `HTTP ${extRes.status}`;
      fallbackReason = `F-6 menolak permintaan (HTTP ${extRes.status}: ${errMsg})`;
      console.warn(`[D1 Integrasi] ✕ ${fallbackReason} [${req.correlationId}]`);

      if (strictF6) {
        return res.status(extRes.status).json({
          code: result?.error?.code || 'F6_UPSTREAM_REJECTED',
          message: errMsg,
          upstreamStatus: extRes.status,
          source: 'F6_LIVE_API',
          correlationId: req.correlationId
        });
      }
    }
  } catch (err) {
    fallbackReason = `Server F-6 tidak terjangkau (${err.message})`;

    if (strictF6) {
      console.warn(`[D1 Integrasi] ✕ ${fallbackReason}. Mode strict aktif: mengembalikan 503 tanpa fallback lokal. [${req.correlationId}]`);
      return res.status(503).json({
        code: 'F6_SERVICE_UNAVAILABLE',
        message: `Layanan F-6 (${F6_BASE}) tidak dapat dihubungi.`,
        source: 'F6_LIVE_API',
        correlationId: req.correlationId
      });
    }
    console.warn(`[D1 Integrasi] ${fallbackReason}. Mengaktifkan fallback lokal.`);
  }

  const tempClients = await prisma.temporaryClient.findMany({
    orderBy: { createdAt: 'desc' }
  });

  const mappedTemp = tempClients.map(tc => ({
    clientId: tc.tempClientId,
    code: tc.tempClientId,
    name: `${tc.companyName} (Draf Sementara)`,
    status: 'active'
  }));

  const combined = [...standardClients, ...mappedTemp];
  res.json({
    data: combined,
    items: combined,
    meta: { page: 1, limit: 50, total: combined.length },
    source,
    upstreamStatus,
    ...(fallbackReason ? { fallbackReason } : {}),
    correlationId: req.correlationId
  });
}));

// ============================================================================
// 3B. ROUTE ADAPTER F6: DETAIL KLIEN (UNTUK VALIDASI & UJI PENOLAKAN 404/401)
// ============================================================================
router.get('/clients/:clientId', asyncHandler(async (req, res) => {
  const { clientId } = req.params;
  const headers = {
    'Accept': 'application/json',
    'X-Correlation-Id': req.correlationId,
    'ngrok-skip-browser-warning': 'true'
  };
  if (req.headers.authorization) {
    headers['Authorization'] = req.headers.authorization;
  }

  try {
    const extRes = await fetchWithTimeout(
      `${F6_BASE}/api/v1/clients/${encodeURIComponent(clientId)}`,
      { method: 'GET', headers }
    );
    const result = await extRes.json().catch(() => ({}));
    return res.status(extRes.status).json({
      ...result,
      source: 'F6_LIVE_API',
      upstreamStatus: extRes.status,
      correlationId: req.correlationId
    });
  } catch (err) {
    return res.status(503).json({
      code: 'F6_SERVICE_UNAVAILABLE',
      message: `Layanan F-6 (${F6_BASE}) tidak dapat dihubungi (${err.message}).`,
      correlationId: req.correlationId
    });
  }
}));

module.exports = router;