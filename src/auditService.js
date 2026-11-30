// src/auditService.js
const crypto = require('crypto');
const { SERVICE_NAME, SERVICE_VERSION } = require('./middleware/requestContext');

const SENSITIVE_KEYS = new Set([
  'password',
  'katasandi',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'secret',
  'apikey',
  'nik',
  'phone',
  'telepon'
]);

class AuditWriteError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuditWriteError';
    this.code = 'AUDIT_WRITE_FAILED';
    this.statusCode = 503;
  }
}

function generateEventId() {
  // UUID v7 berbasis timestamp (48-bit ms) + random bits
  const ms = BigInt(Date.now());
  const bytes = crypto.randomBytes(16);
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function toWibIsoString(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  const shifted = new Date(wibMs);
  return shifted.toISOString().replace('Z', '+07:00');
}

function sanitizeForAudit(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(sanitizeForAudit);
  if (value instanceof Date) return toWibIsoString(value);
  if (typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        clean[k] = '[REDACTED]';
      } else {
        clean[k] = sanitizeForAudit(v);
      }
    }
    return clean;
  }
  return value;
}

function buildProjectSnapshot(project) {
  if (!project) return null;
  return sanitizeForAudit({
    projectId: project.projectId,
    canonicalCode: project.canonicalCode ?? null,
    projectName: project.projectName,
    clientId: project.clientId,
    clientName: project.clientName ?? null,
    amEmployeeId: project.amEmployeeId,
    pmEmployeeId: project.pmEmployeeId ?? null,
    startDate: project.startDate,
    targetEndDate: project.targetEndDate,
    indicativeValue: project.indicativeValue,
    status: project.status,
    poReceived: Boolean(project.poReceived),
    documentsComplete: Boolean(project.documentsComplete),
    rejectionNotes: project.rejectionNotes ?? null
  });
}

function parseJsonSafe(str) {
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch {
    return str;
  }
}

function formatAuditLog(row) {
  return {
    eventId: row.auditLogId,
    auditLogId: row.auditLogId,
    timestamp: toWibIsoString(row.timestamp),
    actor: {
      userId: row.actorUserId,
      name: row.actorName || null,
      role: row.actorRole || 'SYSTEM',
      authMode: row.authMode || 'DEMO_LOCAL'
    },
    action: row.action,
    entityType: row.entityType || 'Project',
    objectId: row.objectId || row.projectId || null,
    projectId: row.projectId || null,
    before: parseJsonSafe(row.beforeState),
    after: parseJsonSafe(row.afterState),
    outcome: row.outcome || 'SUCCESS',
    reason: row.reason || row.details || null,
    details: row.details || row.reason || '',
    correlationId: row.correlationId || null,
    idempotencyKey: row.idempotencyKey || null,
    service: {
      name: row.serviceName || SERVICE_NAME,
      version: row.serviceVersion || SERVICE_VERSION
    }
  };
}

function shouldSimulateAuditFailure(req) {
  if (process.env.NODE_ENV === 'production') return false;
  if (process.env.ALLOW_AUDIT_FAILURE_SIMULATION === 'false') return false;
  const headerVal = req?.headers?.['x-simulate-audit-failure'];
  return String(headerVal || '').toLowerCase() === 'true' || process.env.SIMULATE_AUDIT_FAILURE === 'true';
}

async function writeAuditLog(txOrPrisma, payload, req = null) {
  // Simulasi kegagalan penulisan audit secara terkendali untuk pembuktian AU-05 (Rollback)
  if (shouldSimulateAuditFailure(req)) {
    throw new AuditWriteError(
      'Simulasi kegagalan penulisan jejak audit aktif (X-Simulate-Audit-Failure: true). Transaksi dibatalkan (rollback).'
    );
  }

  const actor = req?.actor || {};
  const idempotencyKey =
    payload.idempotencyKey ||
    (typeof req?.headers?.['idempotency-key'] === 'string'
      ? req.headers['idempotency-key'].trim()
      : null) ||
    null;

  const beforeJson =
    payload.beforeState !== undefined && payload.beforeState !== null
      ? JSON.stringify(sanitizeForAudit(payload.beforeState))
      : null;

  const afterJson =
    payload.afterState !== undefined && payload.afterState !== null
      ? JSON.stringify(sanitizeForAudit(payload.afterState))
      : null;

  const record = await txOrPrisma.projectAuditLog.create({
    data: {
      auditLogId: payload.eventId || generateEventId(),
      projectId: payload.projectId !== undefined ? payload.projectId : null,
      objectId: String(payload.objectId || payload.projectId || ''),
      entityType: payload.entityType || 'Project',
      actorUserId: String(payload.actorUserId || actor.actorUserId || 'ANONYMOUS'),
      actorName: String(payload.actorName || actor.actorName || ''),
      actorRole: String(payload.actorRole || actor.actorRole || 'ANONYMOUS'),
      authMode: String(payload.authMode || req?.authMode || 'DEMO_LOCAL'),
      action: String(payload.action),
      details: String(payload.details || payload.reason || ''),
      beforeState: beforeJson,
      afterState: afterJson,
      outcome: String(payload.outcome || 'SUCCESS'),
      reason: payload.reason || payload.details || null,
      correlationId: String(payload.correlationId || req?.correlationId || ''),
      idempotencyKey,
      serviceName: req?.serviceMeta?.serviceName || SERVICE_NAME,
      serviceVersion: req?.serviceMeta?.serviceVersion || SERVICE_VERSION,
      timestamp: payload.timestamp || new Date()
    }
  });

  return formatAuditLog(record);
}

async function findExistingIdempotentAudit(prisma, { idempotencyKey, action, objectId }) {
  if (!idempotencyKey) return null;
  const where = {
    idempotencyKey,
    action,
    outcome: 'SUCCESS'
  };
  if (objectId) where.objectId = objectId;

  const existing = await prisma.projectAuditLog.findFirst({
    where,
    orderBy: { timestamp: 'desc' }
  });
  return existing ? formatAuditLog(existing) : null;
}

module.exports = {
  AuditWriteError,
  generateEventId,
  toWibIsoString,
  sanitizeForAudit,
  buildProjectSnapshot,
  formatAuditLog,
  writeAuditLog,
  findExistingIdempotentAudit
};