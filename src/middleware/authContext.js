// src/middleware/authContext.js

const DEMO_PREFIX = 'demo-local-token:';

function maskToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (token.length <= 10) return '***REDACTED***';
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

function normalizeRole(roleCode) {
  if (!roleCode) return 'UNKNOWN';
  const upper = String(roleCode).trim().toUpperCase();
  if (upper === 'COO' || upper === 'ACCOUNT_MANAGER' || upper === 'AM') return 'AM';
  if (upper === 'PROJECT_MANAGER' || upper === 'PM') return 'PM';
  if (upper === 'AUDITOR' || upper === 'ADMIN') return upper;
  return upper;
}

function decodeJwtPayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function decodeDemoToken(token) {
  // Format baru: demo-local-token:<base64url JSON>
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

  // Kompatibilitas token fallback UTS sebelumnya
  if (token === 'mock-jwt-token-f1-account-manager-2026') {
    return {
      actorUserId: '01929b4a-6e2a-7b3f-8c71-0ab4e3d9f2a1',
      actorName: 'Fikri Lazuardi Fadilla (AM)',
      actorRole: 'AM',
      rawRoleCode: 'AM',
      email: 'fikri.lazuardi@anaheimnimbus.co.id',
      authMode: 'LOCAL_FALLBACK_D1'
    };
  }

  // Token layanan hulu/konsumen pengujian internal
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
  req.tokenMasked = null;

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      req.tokenMasked = maskToken(token);

      // 1. Cek token Demo Lokal / Fallback
      const demoActor = decodeDemoToken(token);
      if (demoActor) {
        req.actor = demoActor;
        req.authMode = demoActor.authMode;
        return next();
      }

      // 2. Cek JWT dari layanan F-1 Live
      const jwtPayload = decodeJwtPayload(token);
      if (jwtPayload && (jwtPayload.sub || jwtPayload.accountId || jwtPayload.username || jwtPayload.roleCode)) {
        req.actor = {
          actorUserId: String(jwtPayload.accountId || jwtPayload.sub || jwtPayload.userId || 'F1-USER'),
          actorName: String(jwtPayload.name || jwtPayload.username || jwtPayload.email || 'Pengguna F-1'),
          actorRole: normalizeRole(jwtPayload.roleCode || jwtPayload.role || 'AM'),
          rawRoleCode: String(jwtPayload.roleCode || jwtPayload.role || 'AM'),
          email: jwtPayload.email || null,
          authMode: 'F1_LIVE_API'
        };
        req.authMode = 'F1_LIVE_API';
        return next();
      }

      // Token ada tetapi format tidak valid
      req.authMode = 'INVALID_TOKEN';
    }
  }

  return next();
}

function requireAuth(req, res, next) {
  if (!req.actor) {
    return res.status(401).json({
      code: 'UNAUTHORIZED',
      message: 'Autentikasi wajib menggunakan Authorization: Bearer <token> yang sah.',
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
        message: 'Autentikasi wajib menggunakan Authorization: Bearer <token> yang sah.',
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
  normalizeRole
};