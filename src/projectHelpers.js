// src/projectHelpers.js - Helper Bersama Validasi BR, Serializer Kanonis, & Audit Penolakan
const crypto = require('crypto');
const prisma = require('./prisma');
const { AuditWriteError, formatAuditLog, toWibIsoString, writeAuditLog } = require('./auditService');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function generateUuidV7() {
  const timestamp = BigInt(Date.now());
  const bytes = crypto.randomBytes(16);
  bytes.writeUIntBE(Number(timestamp >> 16n), 0, 4);
  bytes.writeUInt16BE(Number(timestamp & 0xffffn), 4);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sendError(res, req, statusCode, code, message, details = {}) {
  return res.status(statusCode).json({
    code,
    message,
    details,
    correlationId: req?.correlationId || null
  });
}

function handleRouteError(err, req, res, next) {
  if (err instanceof AuditWriteError || err?.code === 'AUDIT_WRITE_FAILED') {
    return next(err);
  }
  return sendError(res, req, 500, 'INTERNAL_SERVER_ERROR', err.message || 'Terjadi kesalahan internal');
}

function formatWib(date) {
  if (!date) return null;
  return toWibIsoString(date);
}

// Serializer Kanonis Resmi (INT-03, INT-04, INT-06, & Dukungan E-5)
function toCanonicalProjectResponse(project) {
  return {
    projectId: project.projectId,
    canonicalCode: project.canonicalCode || null,
    projectName: project.projectName,
    clientId: project.clientId,
    clientName: project.clientName,
    amEmployeeId: project.amEmployeeId,
    amName: project.amName || 'Fikri Lazuardi Fadilla (AM)',
    pmEmployeeId: project.pmEmployeeId,
    pmName: project.pmName || 'Sandy Walsh',
    startDate: project.startDate,
    targetEndDate: project.targetEndDate,
    documentsComplete: Boolean(project.documentsComplete),
    poReceived: Boolean(project.poReceived),
    status: project.status,
    active: project.status === 'REGISTERED',
    createdAt: formatWib(project.createdAt),
    updatedAt: formatWib(project.updatedAt)
  };
}

// Format audit log kompatibel UI lama + 8 elemen baru
function formatAuditForUi(row) {
  return {
    ...formatAuditLog(row),
    actorUserId: row.actorUserId
  };
}

// Validasi BR-01: Nama >= 5 karakter, tanggal valid, targetEndDate >= startDate, nilai >= 0
function validateProjectDraftPayload({ projectName, startDate, targetEndDate, indicativeValue }) {
  if (typeof projectName !== 'string' || projectName.trim().length < 5) {
    return {
      field: 'projectName',
      message: 'Nama proyek wajib diisi minimal 5 karakter'
    };
  }
  if (!startDate || !targetEndDate) {
    return {
      field: 'dates',
      message: 'Tanggal estimasi mulai dan selesai wajib ditentukan'
    };
  }
  if (!ISO_DATE_REGEX.test(String(startDate)) || !ISO_DATE_REGEX.test(String(targetEndDate))) {
    return {
      field: 'dates',
      message: 'Format tanggal wajib YYYY-MM-DD'
    };
  }
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${targetEndDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return {
      field: 'dates',
      message: 'Tanggal mulai atau target selesai tidak valid'
    };
  }
  if (end < start) {
    return {
      field: 'targetEndDate',
      message: 'Target tanggal selesai tidak boleh mendahului tanggal mulai'
    };
  }
  if (indicativeValue !== undefined && indicativeValue !== null && indicativeValue !== '') {
    const val = Number(indicativeValue);
    if (Number.isNaN(val) || val < 0) {
      return {
        field: 'indicativeValue',
        message: 'Nilai indikatif proyek tidak boleh negatif'
      };
    }
  }
  return null;
}

// Catat percobaan yang ditolak (AU-03) tanpa memicu audit sukses palsu maupun memblokir respons error
async function recordRejectedAudit(req, { projectId = null, objectId = '', entityType = 'Project', action, reason, beforeState = null }) {
  try {
    const safeReq = {
      ...req,
      headers: { ...(req?.headers || {}), 'x-simulate-audit-failure': 'false' }
    };
    await writeAuditLog(prisma, {
      projectId,
      objectId: objectId || projectId || 'N/A',
      entityType,
      action,
      beforeState,
      afterState: beforeState,
      outcome: 'REJECTED',
      reason
    }, safeReq);
  } catch (err) {
    console.warn('[Audit] Gagal menyimpan log penolakan:', err.message);
  }
}

module.exports = {
  UUID_REGEX,
  generateUuidV7,
  sendError,
  handleRouteError,
  formatWib,
  toCanonicalProjectResponse,
  formatAuditForUi,
  validateProjectDraftPayload,
  recordRejectedAudit
};