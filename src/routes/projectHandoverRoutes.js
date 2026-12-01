// src/routes/projectHandoverRoutes.js - Aturan Bisnis BR-02 (Handover, Approve, Reject, & Dokumen)
const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const { requireAuth } = require('../middleware/authContext');
const {
  buildProjectSnapshot,
  findExistingIdempotentAudit,
  writeAuditLog
} = require('../auditService');
const {
  sendError,
  handleRouteError,
  formatAuditForUi,
  recordRejectedAudit
} = require('../projectHelpers');

function getIdempotencyKey(req) {
  const val = req.headers['idempotency-key'];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim().slice(0, 128) : null;
}

// 1. POST /api/v1/projects/:projectId/handover - AM Mengajukan ke PM (DRAFT / REVISI_HANDOVER -> UNDER_REVIEW)
router.post('/projects/:projectId/handover', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const amNotes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (amNotes.length > 1000) {
      return sendError(res, req, 400, 'VALIDATION_ERROR', 'Catatan balasan maksimal 1000 karakter', {
        field: 'notes'
      });
    }

    const project = await prisma.project.findUnique({ where: { projectId } });
    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
    }

    if (req.actor.actorRole !== 'AM') {
      const reason = `Peran ${req.actor.actorRole} ditolak mengajukan handover (hanya AM yang diizinkan).`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 403, 'FORBIDDEN_ROLE', reason, {
        actorRole: req.actor.actorRole,
        allowedRoles: ['AM']
      });
    }

    // Cek Idempotency-Key (AU-06) sebelum cek transisi status
    const idempotencyKey = getIdempotencyKey(req);
    if (idempotencyKey) {
      const existingAudit = await findExistingIdempotentAudit(prisma, {
        idempotencyKey,
        action: 'HANDOVER',
        objectId: project.projectId
      });
      if (existingAudit) {
        await writeAuditLog(prisma, {
          projectId: project.projectId,
          objectId: project.projectId,
          action: 'HANDOVER_RETRY',
          beforeState: buildProjectSnapshot(project),
          afterState: buildProjectSnapshot(project),
          outcome: 'IDEMPOTENT_REPLAY',
          reason: `Percobaan ulang handover dengan Idempotency-Key ${idempotencyKey} diabaikan (tidak mengubah data).`,
          idempotencyKey
        }, req);

        const current = await prisma.project.findUnique({
          where: { projectId: project.projectId },
          include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
        });
        return res.status(200).json({
          message: 'Permintaan ulang handover terdeteksi (idempotent replay).',
          idempotentReplay: true,
          originalEventId: existingAudit.eventId,
          correlationId: req.correlationId,
          data: { ...current, auditLogs: current.auditLogs.map(formatAuditForUi) }
        });
      }
    }

    // Validasi transisi status: hanya dari DRAFT atau REVISI_HANDOVER
    if (!['DRAFT', 'REVISI_HANDOVER'].includes(project.status)) {
      const reason = `Transisi handover ditolak: proyek berstatus ${project.status}, hanya DRAFT atau REVISI_HANDOVER yang dapat diajukan.`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 409, 'INVALID_STATUS_TRANSITION', reason, {
        currentStatus: project.status,
        allowedSourceStatuses: ['DRAFT', 'REVISI_HANDOVER']
      });
    }

    const beforeSnapshot = buildProjectSnapshot(project);
    const reasonText = amNotes
      ? `AM mengajukan berkas handover untuk peninjauan PM. Catatan AM: ${amNotes}`
      : 'AM mengajukan berkas handover untuk peninjauan PM.';

    const { updatedProject, auditEvent } = await prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { projectId: project.projectId },
        data: { status: 'UNDER_REVIEW' }
      });

      const audit = await writeAuditLog(tx, {
        projectId: updated.projectId,
        objectId: updated.projectId,
        action: 'HANDOVER',
        beforeState: beforeSnapshot,
        afterState: buildProjectSnapshot(updated),
        outcome: 'SUCCESS',
        reason: reasonText,
        idempotencyKey
      }, req);

      return { updatedProject: updated, auditEvent: audit };
    });

    const withLogs = await prisma.project.findUnique({
      where: { projectId: updatedProject.projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });

    return res.status(200).json({
      message: 'Proyek berhasil diserahkan ke PM',
      idempotentReplay: false,
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: { ...withLogs, auditLogs: withLogs.auditLogs.map(formatAuditForUi) }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// 2. POST /api/v1/projects/:projectId/approve - PM Menyetujui (BR-02, AU-01, AU-05, AU-06)
router.post('/projects/:projectId/approve', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const project = await prisma.project.findUnique({ where: { projectId } });

    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
    }

    // 1. Validasi Peran Wajib PM (BR-02 & AU-03)
    if (req.actor.actorRole !== 'PM') {
      const reason = `Peran ${req.actor.actorRole} ditolak menyetujui proyek (hanya PM yang berwenang melakukan pengesahan REGISTERED).`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'APPROVE_HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 403, 'FORBIDDEN_ROLE', reason, {
        actorRole: req.actor.actorRole,
        allowedRoles: ['PM']
      });
    }

    // 2. Cek Idempotency-Key untuk mencegah penerbitan kode/mutasi ganda (AU-06)
    const idempotencyKey = getIdempotencyKey(req);
    if (idempotencyKey) {
      const existingAudit = await findExistingIdempotentAudit(prisma, {
        idempotencyKey,
        action: 'APPROVE_HANDOVER',
        objectId: project.projectId
      });
      if (existingAudit) {
        await writeAuditLog(prisma, {
          projectId: project.projectId,
          objectId: project.projectId,
          action: 'APPROVE_HANDOVER_RETRY',
          beforeState: buildProjectSnapshot(project),
          afterState: buildProjectSnapshot(project),
          outcome: 'IDEMPOTENT_REPLAY',
          reason: `Permintaan ulang approve dengan Idempotency-Key ${idempotencyKey} dibedakan di audit tanpa mengubah kode kanonis ${project.canonicalCode}.`,
          idempotencyKey
        }, req);

        const current = await prisma.project.findUnique({
          where: { projectId: project.projectId },
          include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
        });

        return res.status(200).json({
          message: 'Permintaan ulang persetujuan terdeteksi (idempotent replay); tidak menerbitkan kode kanonis ganda.',
          idempotentReplay: true,
          originalEventId: existingAudit.eventId,
          correlationId: req.correlationId,
          data: { ...current, auditLogs: current.auditLogs.map(formatAuditForUi) }
        });
      }
    }

    // 3. Validasi Transisi Status: Wajib dari UNDER_REVIEW (BR-02 & AU-03)
    if (project.status !== 'UNDER_REVIEW') {
      const reason = `Pengesahan ditolak: proyek berstatus ${project.status}. Hanya proyek berstatus UNDER_REVIEW yang dapat disetujui menjadi REGISTERED.`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'APPROVE_HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 409, 'INVALID_STATUS_TRANSITION', reason, {
        currentStatus: project.status,
        requiredStatus: 'UNDER_REVIEW'
      });
    }

    const beforeSnapshot = buildProjectSnapshot(project);

    // 4. Transaksi Atomik (Update status + kode YYYYXX + tulis audit -> rollback bila gagal AU-05)
    const { updatedProject, auditEvent } = await prisma.$transaction(async (tx) => {
      const yearPrefix = String(new Date().getFullYear());
      const allProjectsWithCode = await tx.project.findMany({
        where: { canonicalCode: { startsWith: yearPrefix } },
        select: { canonicalCode: true }
      });

      let maxSeq = 0;
      for (const p of allProjectsWithCode) {
        if (p.canonicalCode && p.canonicalCode.length >= 6) {
          const seq = parseInt(p.canonicalCode.slice(4), 10);
          if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
        }
      }

      const canonicalCode = project.canonicalCode || `${yearPrefix}${String(maxSeq + 1).padStart(2, '0')}`;
      const updateData = {
        status: 'REGISTERED',
        canonicalCode,
        rejectionNotes: null
      };
      if (typeof req.body?.poReceived === 'boolean') {
        updateData.poReceived = req.body.poReceived;
      }

      const updated = await tx.project.update({
        where: { projectId: project.projectId },
        data: updateData
      });

      const audit = await writeAuditLog(tx, {
        projectId: updated.projectId,
        objectId: updated.projectId,
        action: 'APPROVE_HANDOVER',
        beforeState: beforeSnapshot,
        afterState: buildProjectSnapshot(updated),
        outcome: 'SUCCESS',
        reason: `PM (${req.actor.actorName}) menyetujui handover. Kode resmi ${canonicalCode} diterbitkan (poReceived=${updated.poReceived}).`,
        idempotencyKey
      }, req);

      return { updatedProject: updated, auditEvent: audit };
    });

    const withLogs = await prisma.project.findUnique({
      where: { projectId: updatedProject.projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });

    return res.status(200).json({
      message: 'Proyek berhasil disetujui & berstatus REGISTERED',
      idempotentReplay: false,
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: { ...withLogs, auditLogs: withLogs.auditLogs.map(formatAuditForUi) }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// 3. POST /api/v1/projects/:projectId/reject - PM Menolak Handover (BR-02: Min 20 karakter, AU-02)
router.post('/projects/:projectId/reject', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const project = await prisma.project.findUnique({ where: { projectId } });

    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
    }

    // 1. Validasi Peran Wajib PM
    if (req.actor.actorRole !== 'PM') {
      const reason = `Peran ${req.actor.actorRole} ditolak menolak handover (hanya PM yang berwenang).`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'REJECT_HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 403, 'FORBIDDEN_ROLE', reason, {
        actorRole: req.actor.actorRole,
        allowedRoles: ['PM']
      });
    }

    // 2. Cek Idempotency-Key (AU-06)
    const idempotencyKey = getIdempotencyKey(req);
    if (idempotencyKey) {
      const existingAudit = await findExistingIdempotentAudit(prisma, {
        idempotencyKey,
        action: 'REJECT_HANDOVER',
        objectId: project.projectId
      });
      if (existingAudit) {
        await writeAuditLog(prisma, {
          projectId: project.projectId,
          objectId: project.projectId,
          action: 'REJECT_HANDOVER_RETRY',
          beforeState: buildProjectSnapshot(project),
          afterState: buildProjectSnapshot(project),
          outcome: 'IDEMPOTENT_REPLAY',
          reason: `Permintaan ulang reject dengan Idempotency-Key ${idempotencyKey} dibedakan di audit tanpa mutasi ganda.`,
          idempotencyKey
        }, req);

        const current = await prisma.project.findUnique({
          where: { projectId: project.projectId },
          include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
        });
        return res.status(200).json({
          message: 'Permintaan ulang penolakan terdeteksi (idempotent replay).',
          idempotentReplay: true,
          originalEventId: existingAudit.eventId,
          correlationId: req.correlationId,
          data: { ...current, auditLogs: current.auditLogs.map(formatAuditForUi) }
        });
      }
    }

    // 3. Validasi Status Awal Wajib UNDER_REVIEW
    if (project.status !== 'UNDER_REVIEW') {
      const reason = `Penolakan handover ditolak: proyek berstatus ${project.status}, hanya UNDER_REVIEW yang dapat dikembalikan untuk revisi.`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'REJECT_HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 409, 'INVALID_STATUS_TRANSITION', reason, {
        currentStatus: project.status,
        requiredStatus: 'UNDER_REVIEW'
      });
    }

    // 4. Validasi Batas Karakter Catatan Penolakan (BR-02 / Q-04: Minimal 20 karakter)
    const rejectionReason = String(req.body?.notes || req.body?.reason || req.body?.rejectionNotes || '').trim();
    if (rejectionReason.length < 20) {
      const reason = `Catatan penolakan PM ditolak (${rejectionReason.length} karakter; wajib minimal 20 karakter).`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'REJECT_HANDOVER',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 400, 'VALIDATION_ERROR', 'Catatan penolakan PM wajib diisi minimal 20 karakter', {
        field: 'notes',
        minLength: 20,
        actualLength: rejectionReason.length
      });
    }

    const beforeSnapshot = buildProjectSnapshot(project);

    const { updatedProject, auditEvent } = await prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { projectId: project.projectId },
        data: {
          status: 'REVISI_HANDOVER',
          rejectionNotes: rejectionReason
        }
      });

      const audit = await writeAuditLog(tx, {
        projectId: updated.projectId,
        objectId: updated.projectId,
        action: 'REJECT_HANDOVER',
        beforeState: beforeSnapshot,
        afterState: buildProjectSnapshot(updated),
        outcome: 'SUCCESS',
        reason: rejectionReason,
        idempotencyKey
      }, req);

      return { updatedProject: updated, auditEvent: audit };
    });

    const withLogs = await prisma.project.findUnique({
      where: { projectId: updatedProject.projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });

    return res.status(200).json({
      message: 'Handover dikembalikan ke AM untuk revisi',
      idempotentReplay: false,
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: { ...withLogs, auditLogs: withLogs.auditLogs.map(formatAuditForUi) }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// 4. PATCH /api/v1/projects/:projectId/documents-status - Sakelar Kelengkapan WI-01 & PO
router.patch('/projects/:projectId/documents-status', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const project = await prisma.project.findUnique({ where: { projectId } });
    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
    }

    const dataToUpdate = {};
    if (typeof req.body?.documentsComplete === 'boolean') {
      dataToUpdate.documentsComplete = req.body.documentsComplete;
    }
    if (typeof req.body?.poReceived === 'boolean') {
      dataToUpdate.poReceived = req.body.poReceived;
    }

    if (Object.keys(dataToUpdate).length === 0) {
      return sendError(res, req, 400, 'VALIDATION_ERROR', 'Minimal satu flag boolean (documentsComplete atau poReceived) wajib dikirim.');
    }

    const beforeSnapshot = buildProjectSnapshot(project);

    const { updatedProject, auditEvent } = await prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { projectId: project.projectId },
        data: dataToUpdate
      });

      const audit = await writeAuditLog(tx, {
        projectId: updated.projectId,
        objectId: updated.projectId,
        action: 'UPDATE_DOC_STATUS',
        beforeState: beforeSnapshot,
        afterState: buildProjectSnapshot(updated),
        outcome: 'SUCCESS',
        reason: `Status dokumen diperbarui (documentsComplete=${updated.documentsComplete}, poReceived=${updated.poReceived}).`
      }, req);

      return { updatedProject: updated, auditEvent: audit };
    });

    const withLogs = await prisma.project.findUnique({
      where: { projectId: updatedProject.projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });

    return res.status(200).json({
      message: 'Status kelengkapan berkas berhasil diperbarui',
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: { ...withLogs, auditLogs: withLogs.auditLogs.map(formatAuditForUi) }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

module.exports = router;