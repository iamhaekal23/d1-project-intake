// src/auditRoutes.js - Endpoint Baca & Proteksi Integritas Jejak Audit
const express = require('express');
const router = express.Router();
const prisma = require('./prisma');
const asyncHandler = require('./asyncHandler');
const { requireAuth, requireRole } = require('./middleware/authContext');
const { formatAuditLog, writeAuditLog } = require('./auditService');

// GET /api/v1/audit-logs - Baca daftar jejak audit (filter & urutan waktu)
router.get('/audit-logs', requireAuth, requireRole(['AM', 'PM', 'AUDITOR', 'ADMIN']), asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const sortOrder = String(req.query.order || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

  const where = {};
  if (req.query.objectId || req.query.projectId) {
    const targetId = String(req.query.objectId || req.query.projectId).trim();
    where.OR = [
      { objectId: targetId },
      { projectId: targetId }
    ];
  }
  if (req.query.action) {
    where.action = String(req.query.action).trim();
  }
  if (req.query.outcome) {
    where.outcome = String(req.query.outcome).trim().toUpperCase();
  }
  if (req.query.correlationId) {
    where.correlationId = String(req.query.correlationId).trim();
  }
  if (req.query.actorRole) {
    where.actorRole = String(req.query.actorRole).trim().toUpperCase();
  }

  const [total, rows] = await prisma.$transaction([
    prisma.projectAuditLog.count({ where }),
    prisma.projectAuditLog.findMany({
      where,
      orderBy: { timestamp: sortOrder },
      skip: (page - 1) * limit,
      take: limit
    })
  ]);

  return res.status(200).json({
    data: rows.map(formatAuditLog),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
      order: sortOrder
    },
    correlationId: req.correlationId
  });
}));

// GET /api/v1/audit-logs/:eventId - Detail satu peristiwa audit
router.get('/audit-logs/:eventId', requireAuth, requireRole(['AM', 'PM', 'AUDITOR', 'ADMIN']), asyncHandler(async (req, res) => {
  const { eventId } = req.params;
  const row = await prisma.projectAuditLog.findUnique({
    where: { auditLogId: eventId }
  });

  if (!row) {
    return res.status(404).json({
      code: 'AUDIT_LOG_NOT_FOUND',
      message: `Catatan audit dengan ID ${eventId} tidak ditemukan.`,
      correlationId: req.correlationId
    });
  }

  return res.status(200).json({
    data: formatAuditLog(row),
    correlationId: req.correlationId
  });
}));

// Proteksi Immutable (AU-04): Tolak setiap upaya ubah atau hapus catatan audit
const rejectAuditMutation = asyncHandler(async (req, res) => {
  const targetEventId = req.params.eventId || 'BULK';

  // Catat percobaan manipulasi audit sebagai peristiwa REJECTED (tanpa mengubah record target)
  try {
    await writeAuditLog(prisma, {
      projectId: null,
      objectId: targetEventId,
      entityType: 'ProjectAuditLog',
      action: `ATTEMPT_${req.method}_AUDIT_LOG`,
      outcome: 'REJECTED',
      reason: `Percobaan ${req.method} terhadap catatan audit ${targetEventId} ditolak karena jejak audit bersifat immutable.`
    }, req);
  } catch (logErr) {
    console.warn('[Audit] Gagal mencatat percobaan mutasi audit:', logErr.message);
  }

  return res.status(403).json({
    code: 'AUDIT_LOG_IMMUTABLE',
    message: 'Catatan jejak audit bersifat append-only (hanya baca) dan tidak dapat diubah atau dihapus.',
    details: {
      method: req.method,
      targetEventId
    },
    correlationId: req.correlationId
  });
});

router.put('/audit-logs/:eventId', requireAuth, rejectAuditMutation);
router.patch('/audit-logs/:eventId', requireAuth, rejectAuditMutation);
router.delete('/audit-logs/:eventId', requireAuth, rejectAuditMutation);
router.delete('/audit-logs', requireAuth, rejectAuditMutation);

module.exports = router;