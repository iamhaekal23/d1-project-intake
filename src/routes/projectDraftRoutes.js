// src/routes/projectDraftRoutes.js - Aturan Bisnis BR-01 (Buat, Ubah Draf, & Klien Sementara)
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
  generateUuidV7,
  sendError,
  handleRouteError,
  formatAuditForUi,
  validateProjectDraftPayload,
  recordRejectedAudit
} = require('../projectHelpers');

// POST /api/v1/projects - Pendaftaran Draf Proyek Baru (BR-01: Peran AM, nama >= 5, tanggal kronologis)
router.post('/projects', requireAuth, async (req, res, next) => {
  try {
    // 1. Penegakan Hak Akses Peran AM
    if (req.actor.actorRole !== 'AM') {
      const reason = `Peran ${req.actor.actorRole} ditolak membuat draf proyek (hanya AM yang diizinkan).`;
      await recordRejectedAudit(req, {
        objectId: 'NEW_DRAFT',
        action: 'CREATE_DRAFT',
        reason
      });
      return sendError(res, req, 403, 'FORBIDDEN_ROLE', reason, {
        actorRole: req.actor.actorRole,
        allowedRoles: ['AM']
      });
    }

    // 2. Validasi Aturan Bisnis BR-01 di Sisi Server
    const validationErr = validateProjectDraftPayload(req.body || {});
    if (validationErr) {
      await recordRejectedAudit(req, {
        objectId: 'NEW_DRAFT',
        action: 'CREATE_DRAFT',
        reason: `Validasi BR-01 gagal (${validationErr.field}): ${validationErr.message}`
      });
      return sendError(res, req, 400, 'VALIDATION_ERROR', validationErr.message, {
        field: validationErr.field
      });
    }

    // 3. Cek Idempotency-Key (Anti-duplikasi jika request POST diulang)
    const idempotencyKey =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key'].trim()
        : null;

    if (idempotencyKey) {
      const existingAudit = await findExistingIdempotentAudit(prisma, {
        idempotencyKey,
        action: 'CREATE_DRAFT'
      });
      if (existingAudit && existingAudit.objectId) {
        const existingProject = await prisma.project.findUnique({
          where: { projectId: existingAudit.objectId },
          include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
        });
        if (existingProject) {
          await writeAuditLog(prisma, {
            projectId: existingProject.projectId,
            objectId: existingProject.projectId,
            action: 'CREATE_DRAFT_RETRY',
            beforeState: buildProjectSnapshot(existingProject),
            afterState: buildProjectSnapshot(existingProject),
            outcome: 'IDEMPOTENT_REPLAY',
            reason: `Permintaan ulang dengan Idempotency-Key ${idempotencyKey} mengembalikan draf awal tanpa duplikasi.`,
            idempotencyKey
          }, req);

          return res.status(200).json({
            message: 'Permintaan ulang terdeteksi (idempotent replay); tidak membuat draf ganda.',
            idempotentReplay: true,
            originalEventId: existingAudit.eventId,
            correlationId: req.correlationId,
            data: {
              ...existingProject,
              auditLogs: existingProject.auditLogs.map(formatAuditForUi)
            }
          });
        }
      }
    }

    const {
      projectName,
      clientId,
      clientName,
      amEmployeeId,
      amName,
      pmEmployeeId,
      pmName,
      startDate,
      targetEndDate,
      indicativeValue
    } = req.body;

    const projectId = generateUuidV7();
    const resolvedAmId = req.actor.actorUserId || amEmployeeId || '01929b4a-6e2a-7b3f-8c71-0ab4e3d9f2a1';
    const resolvedAmName = req.actor.actorName || amName || 'Fikri Lazuardi Fadilla (AM)';

    // 4. Transaksi Atomik: Simpan Project + Tulis Jejak Audit (Rollback jika audit gagal - AU-05)
    const { createdProject, auditEvent } = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          projectId,
          canonicalCode: null,
          projectName: projectName.trim(),
          clientId: clientId || 'CL-TEMP',
          clientName: clientName || clientId || 'Klien Sementara',
          amEmployeeId: resolvedAmId,
          amName: resolvedAmName,
          pmEmployeeId: pmEmployeeId || '01929b4a-5f10-7a22-9d44-3c8f1b2e7a90',
          pmName: pmName || 'Sandy Walsh',
          startDate,
          targetEndDate,
          indicativeValue: Number(indicativeValue) || 0,
          documentsComplete: false,
          poReceived: false,
          status: 'DRAFT'
        }
      });

      const audit = await writeAuditLog(tx, {
        projectId: created.projectId,
        objectId: created.projectId,
        action: 'CREATE_DRAFT',
        beforeState: null,
        afterState: buildProjectSnapshot(created),
        outcome: 'SUCCESS',
        reason: `Draf proyek "${created.projectName}" dibuat oleh AM (${resolvedAmName}).`,
        idempotencyKey
      }, req);

      return { createdProject: created, auditEvent: audit };
    });

    const withLogs = await prisma.project.findUnique({
      where: { projectId: createdProject.projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });

    return res.status(201).json({
      message: 'Draf proyek berhasil disimpan',
      idempotentReplay: false,
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: {
        ...withLogs,
        auditLogs: withLogs.auditLogs.map(formatAuditForUi)
      }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// PUT /api/v1/projects/:projectId - Ubah Data Draf Proyek (BR-01, hanya AM & non-REGISTERED)
router.put('/projects/:projectId', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const project = await prisma.project.findUnique({ where: { projectId } });

    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
    }

    if (req.actor.actorRole !== 'AM') {
      const reason = `Peran ${req.actor.actorRole} ditolak mengubah data proyek (hanya AM yang diizinkan).`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'UPDATE_DRAFT',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 403, 'FORBIDDEN_ROLE', reason, {
        actorRole: req.actor.actorRole,
        allowedRoles: ['AM']
      });
    }

    if (project.status === 'REGISTERED') {
      const reason = 'Proyek yang telah REGISTERED bersifat read-only dan tidak dapat diubah tanpa amandemen COO.';
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'UPDATE_DRAFT',
        reason,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 400, 'IMMUTABLE_ERROR', reason, { status: project.status });
    }

    const nextPayload = {
      projectName: req.body.projectName !== undefined ? String(req.body.projectName) : project.projectName,
      startDate: req.body.startDate !== undefined ? String(req.body.startDate) : project.startDate,
      targetEndDate: req.body.targetEndDate !== undefined ? String(req.body.targetEndDate) : project.targetEndDate,
      indicativeValue: req.body.indicativeValue !== undefined ? req.body.indicativeValue : project.indicativeValue
    };

    const validationErr = validateProjectDraftPayload(nextPayload);
    if (validationErr) {
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'UPDATE_DRAFT',
        reason: `Validasi BR-01 gagal saat ubah draf (${validationErr.field}): ${validationErr.message}`,
        beforeState: buildProjectSnapshot(project)
      });
      return sendError(res, req, 400, 'VALIDATION_ERROR', validationErr.message, {
        field: validationErr.field
      });
    }

    const beforeSnapshot = buildProjectSnapshot(project);

    const { updatedProject, auditEvent } = await prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { projectId },
        data: {
          projectName: nextPayload.projectName.trim(),
          clientId: req.body.clientId || project.clientId,
          clientName: req.body.clientName || project.clientName,
          pmEmployeeId: req.body.pmEmployeeId || project.pmEmployeeId,
          pmName: req.body.pmName || project.pmName,
          startDate: nextPayload.startDate,
          targetEndDate: nextPayload.targetEndDate,
          indicativeValue: Number(nextPayload.indicativeValue) || 0
        }
      });

      const audit = await writeAuditLog(tx, {
        projectId: updated.projectId,
        objectId: updated.projectId,
        action: 'UPDATE_DRAFT',
        beforeState: beforeSnapshot,
        afterState: buildProjectSnapshot(updated),
        outcome: 'SUCCESS',
        reason: `Data draf proyek "${updated.projectName}" diperbarui oleh AM.`
      }, req);

      return { updatedProject: updated, auditEvent: audit };
    });

    const withLogs = await prisma.project.findUnique({
      where: { projectId: updatedProject.projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });

    return res.status(200).json({
      message: 'Data proyek berhasil diperbarui',
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: {
        ...withLogs,
        auditLogs: withLogs.auditLogs.map(formatAuditForUi)
      }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// POST /api/v1/temporary-clients - Penampung Klien Sementara (Mitigasi Q-09 / Regresi B-A1-02)
router.post('/temporary-clients', requireAuth, async (req, res, next) => {
  try {
    const companyName = typeof req.body?.companyName === 'string' ? req.body.companyName.trim() : '';
    if (companyName.length < 3) {
      return sendError(res, req, 400, 'VALIDATION_ERROR', 'Nama instansi klien sementara wajib minimal 3 karakter', {
        field: 'companyName'
      });
    }

    const tempClientId = `TEMP-${Date.now().toString().slice(-4)}`;
    const { created, auditEvent } = await prisma.$transaction(async (tx) => {
      const tc = await tx.temporaryClient.create({
        data: {
          tempClientId,
          companyName,
          syncStatus: 'PENDING'
        }
      });

      const audit = await writeAuditLog(tx, {
        projectId: null,
        objectId: tc.tempClientId,
        entityType: 'TemporaryClient',
        action: 'CREATE_TEMP_CLIENT',
        beforeState: null,
        afterState: tc,
        outcome: 'SUCCESS',
        reason: `Draf klien sementara "${tc.companyName}" dibuat sebagai fallback CRM F-6.`
      }, req);

      return { created: tc, auditEvent: audit };
    });

    return res.status(201).json({
      clientId: created.tempClientId,
      code: created.tempClientId,
      companyName: created.companyName,
      name: `${created.companyName} (Draf Sementara)`,
      status: 'Aktif',
      eventId: auditEvent.eventId,
      correlationId: req.correlationId
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

module.exports = router;