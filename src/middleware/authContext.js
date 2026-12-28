// src/middleware/authContext.js
const jwt = require('jsonwebtoken');

const DEMO_PREFIX = 'demo-local-token:';
const DEFAULT_F1_JWT_SECRET = 'ganti-dengan-rahasia-acak-minimal-32-karakter';

function getJwtSecret() {
  return process.env.JWT_SECRET || DEFAULT_F1_JWT_SECRET;
}

function isDemoTokensAllowed() {
  return String(process.env.ALLOW_DEMO_TOKENS || 'false').toLowerCase() === 'true';
}

function maskToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (token.length <= 10) return '***REDACTED***';
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

const KNOWN_F1_ACCOUNT_NAMES = {
  '01929b4a-d456-72aa-8c67-5f6a708192a3': 'Account Manager',
  '01929b4a-e567-73bb-8c78-6a7b8c9d0e14': 'PM Uji'
};

function resolveF1ActorName(jwtPayload, normalizedRole) {
  const explicitName =
    jwtPayload.fullName ||
    jwtPayload.namaLengkap ||
    jwtPayload.name ||
    jwtPayload.username ||
    jwtPayload.email;
  if (explicitName && String(explicitName).trim()) {
    return String(explicitName).trim();
  }
  const accountId = String(jwtPayload.accountId || jwtPayload.sub || jwtPayload.userId || '').trim();
  if (accountId && KNOWN_F1_ACCOUNT_NAMES[accountId]) {
    return KNOWN_F1_ACCOUNT_NAMES[accountId];
  }
  if (normalizedRole === 'AM') return 'Account Manager';
  if (normalizedRole === 'PM') return 'Project Manager';
  if (normalizedRole === 'ADMIN') return 'Administrator';
  if (normalizedRole === 'AUDITOR') return 'Auditor';
  return 'Pengguna F-1';
}

function normalizeRole(roleCode) {
  if (!roleCode) return 'UNKNOWN';
  const upper = String(roleCode).trim().toUpperCase();
  if (upper === 'COO' || upper === 'ACCOUNT_MANAGER' || upper === 'AM') return 'AM';
  if (upper === 'PROJECT_MANAGER' || upper === 'PM') return 'PM';
  if (upper === 'AUDITOR' || upper === 'ADMIN') return upper;
  return upper;
}

function verifyF1Jwt(token) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'INVALID_TOKEN', message: 'Format token JWT tidak valid.' };
  }

  try {
    // F-1 menandatangani token dengan HS256; algoritma lain dan tanda tangan palsu ditolak.
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || typeof decoded !== 'object') {
      return { valid: false, reason: 'INVALID_TOKEN', message: 'Payload token JWT tidak valid.' };
    }
    if (!decoded.accountId && !decoded.sub && !decoded.username && !decoded.roleCode) {
      return {
        valid: false,
        reason: 'INVALID_TOKEN',
        message: 'Token JWT tidak memuat klaim identitas yang dibutuhkan.'
      };
    }
    return { valid: true, payload: decoded };
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') {
      return { valid: false, reason: 'TOKEN_EXPIRED', message: 'Token JWT telah kedaluwarsa.' };
    }
    return {
      valid: false,
      reason: 'INVALID_TOKEN',
      message: 'Tanda tangan token JWT tidak sah atau token rusak.'
    };
  }
}

function decodeDemoToken(token) {
  // Format demo lokal: demo-local-token:<base64url JSON>
  if (token.startsWith(DEMO_PREFIX)) {
    const encoded = token.slice(DEMO_PREFIX.length);
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      return {
        actorUserId: parsed.akunId || parsed.employeeId || 'DEMO-USER',
        actorName: parsed.namaLengkap || 'Pengguna Demo Lokal',
        actorRole: normalizeRole(parsed.peran || parsed.roleCode || 'AM'),
        rawRoleCode: parsed.roleCode || parsed.peran || 'AM',
        email: parsed.email || null,
        authMode: 'DEMO_LOCAL'
      };
    } catch {
      return null;
    }
  }

  // Kompatibilitas token fallback UTS sebelumnya (hanya aktif jika ALLOW_DEMO_TOKENS=true)
  if (token === 'mock-jwt-token-f1-account-manager-2026') {
    return {
      actorUserId: '01929b4a-d456-72aa-8c67-5f6a708192a3',
      actorName: 'Account Manager (Demo)',
      actorRole: 'AM',
      rawRoleCode: 'AM',
      email: 'account.manager@anaheimnimbus.co.id',
      authMode: 'LOCAL_FALLBACK_D1'
    };
  }

  // Token layanan pengujian lama (hanya aktif jika ALLOW_DEMO_TOKENS=true)
  if (token === 'token-coo') {
    return {
      actorUserId: 'SERVICE-COO',
      actorName: 'Service Actor COO',
      actorRole: 'AM',
      rawRoleCode: 'COO',
      email: null,
      authMode: 'SERVICE_TOKEN'
    };
  }

  return null;
}

function encodeDemoToken(userObj) {
  const payload = {
    akunId: userObj.akunId || userObj.employeeId || 'DEMO-USER',
    employeeId: userObj.employeeId || null,
    namaLengkap: userObj.namaLengkap || 'Pengguna Demo',
    peran: normalizeRole(userObj.peran || userObj.roleCode || 'AM'),
    roleCode: userObj.roleCode || userObj.peran || 'AM',
    email: userObj.email || null,
    issuedAt: new Date().toISOString()
  };
  return `${DEMO_PREFIX}${Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')}`;
}

function authContext(req, res, next) {
  const authHeader = req.headers.authorization || '';
  req.actor = null;
  req.authMode = 'ANONYMOUS';
  req.authErrorReason = null;
  req.tokenMasked = null;

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      req.tokenMasked = maskToken(token);

      // 1. Cek token Demo Lokal / Fallback (HANYA jika ALLOW_DEMO_TOKENS=true)
      const demoActor = decodeDemoToken(token);
      if (demoActor) {
        if (isDemoTokensAllowed()) {
          req.actor = demoActor;
          req.authMode = demoActor.authMode;
        } else {
          req.authMode = 'DEMO_TOKEN_DISABLED';
          req.authErrorReason = 'Token demo tidak diizinkan pada mode ini. Gunakan JWT asli dari F-1.';
        }
        return next();
      }

      // 2. Verifikasi JWT HS256 dari layanan F-1 Live (tanda tangan, algoritma, & exp)
      const jwtResult = verifyF1Jwt(token);
      if (jwtResult.valid) {
        const jwtPayload = jwtResult.payload;
        const normalizedRole = normalizeRole(jwtPayload.roleCode || jwtPayload.role || 'AM');
        req.actor = {
          actorUserId: String(jwtPayload.accountId || jwtPayload.sub || jwtPayload.userId || 'F1-USER'),
          employeeId: jwtPayload.employeeId || null,
          actorName: resolveF1ActorName(jwtPayload, normalizedRole),
          actorRole: normalizedRole,
          rawRoleCode: String(jwtPayload.roleCode || jwtPayload.role || 'AM'),
          email: jwtPayload.email || null,
          authMode: 'F1_LIVE_API'
        };
        req.authMode = 'F1_LIVE_API';
        return next();
      }

      req.authMode = jwtResult.reason;
      req.authErrorReason = jwtResult.message;
    }
  }

  return next();
}

function requireAuth(req, res, next) {
  if (!req.actor) {
    return res.status(401).json({
      code: 'UNAUTHORIZED',
      message:
        req.authErrorReason ||
        'Autentikasi wajib menggunakan Authorization: Bearer <token> yang sah.',
      details: {
        authMode: req.authMode
      },
      correlationId: req.correlationId
    });
  }
  return next();
}

function requireRole(allowedRoles = []) {
  const normalizedAllowed = allowedRoles.map(normalizeRole);
  return (req, res, next) => {
    if (!req.actor) {
      return res.status(401).json({
        code: 'UNAUTHORIZED',
        message:
          req.authErrorReason ||
          'Autentikasi wajib menggunakan Authorization: Bearer <token> yang sah.',
        details: {
          authMode: req.authMode
        },
        correlationId: req.correlationId
      });
    }
    if (!normalizedAllowed.includes(req.actor.actorRole)) {
      return res.status(403).json({
        code: 'FORBIDDEN_ROLE',
        message: `Peran ${req.actor.actorRole} tidak memiliki izin untuk aksi ini. Peran yang diizinkan: ${normalizedAllowed.join(', ')}.`,
        details: {
          actorRole: req.actor.actorRole,
          allowedRoles: normalizedAllowed,
          authMode: req.authMode
        },
        correlationId: req.correlationId
      });
    }
    return next();
  };
}

module.exports = {
  authContext,
  requireAuth,
  requireRole,
  encodeDemoToken,
  maskToken,
  normalizeRole,
  isDemoTokensAllowed
};