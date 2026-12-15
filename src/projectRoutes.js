// src/projectRoutes.js - Endpoint REST API Modul D-1 (BR-03, API Kanonis, Charter, & Router Induk)
const express = require('express');
const router = express.Router();
const prisma = require('./prisma');
const { requireAuth } = require('./middleware/authContext');
const { buildProjectSnapshot, writeAuditLog } = require('./auditService');
const {
  UUID_REGEX,
  sendError,
  handleRouteError,
  toCanonicalProjectResponse,
  formatAuditForUi,
  recordRejectedAudit
} = require('./projectHelpers');

const projectDraftRoutes = require('./routes/projectDraftRoutes');
const projectHandoverRoutes = require('./routes/projectHandoverRoutes');

// Pasang sub-router BR-01 (Draft) & BR-02 (Handover/Approve/Reject/Doc)
router.use(projectDraftRoutes);
router.use(projectHandoverRoutes);

// 1. GET /api/v1/projects - Koleksi Proyek (Paging Konsumen E-2 & Dasbor D-1)
router.get('/projects', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 3);
    const status = req.query.status;
    const q = req.query.q ? req.query.q.trim().toLowerCase() : '';
    const pmEmployeeId = req.query.pmEmployeeId;

    const where = {};
    if (status && status !== 'ALL') where.status = status;
    if (pmEmployeeId) where.pmEmployeeId = pmEmployeeId;
    if (q) {
      where.OR = [
        { projectName: { contains: q } },
        { clientName: { contains: q } },
        { canonicalCode: { contains: q } }
      ];
    }

    const [total, rawProjects] = await Promise.all([
      prisma.project.count({ where }),
      prisma.project.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
      })
    ]);

    const formatted = rawProjects.map((p) => ({
      ...p,
      auditLogs: (p.auditLogs || []).map(formatAuditForUi)
    }));

    return res.json({
      data: formatted,
      items: formatted,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1
      },
      correlationId: req.correlationId
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// 2. GET /api/v1/projects/:projectId - Detail Proyek Kanonis (BR-03 / API-K01-07)
router.get('/projects/:projectId', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;

    if (!UUID_REGEX.test(projectId)) {
      return sendError(
        res,
        req,
        400,
        'INVALID_PROJECT_ID_FORMAT',
        `Format projectId '${projectId}' tidak valid. Parameter harus berupa UUID v7`,
        { requestedProjectId: projectId }
      );
    }

    const project = await prisma.project.findUnique({ where: { projectId } });
    if (!project) {
      return sendError(
        res,
        req,
        404,
        'PROJECT_NOT_FOUND',
        `Data proyek dengan ID ${projectId} tidak ditemukan di sistem intake`,
        { requestedProjectId: projectId }
      );
    }

    return res.json(toCanonicalProjectResponse(project));
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// Detail untuk UI intake; nilai indikatif & audit log tidak diekspos ke API kanonis publik.
router.get('/projects/:projectId/intake-detail', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;

    if (!UUID_REGEX.test(projectId)) {
      return sendError(
        res,
        req,
        400,
        'INVALID_PROJECT_ID_FORMAT',
        `Format projectId '${projectId}' tidak valid. Parameter harus berupa UUID v7`,
        { requestedProjectId: projectId }
      );
    }

    const project = await prisma.project.findUnique({
      where: { projectId },
      include: { auditLogs: { orderBy: { timestamp: 'desc' } } }
    });
    if (!project) {
      return sendError(
        res,
        req,
        404,
        'PROJECT_NOT_FOUND',
        `Data proyek dengan ID ${projectId} tidak ditemukan di sistem intake`,
        { requestedProjectId: projectId }
      );
    }

    return res.json({
      ...toCanonicalProjectResponse(project),
      indicativeValue: Number(project.indicativeValue ?? 0),
      rejectionNotes: project.rejectionNotes,
      auditLogs: (project.auditLogs || []).map(formatAuditForUi),
      correlationId: req.correlationId
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// 3. GET /api/v1/projects/:projectId/charter - Unduh PDF Project Charter
router.get('/projects/:projectId/charter', async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const project = await prisma.project.findFirst({
      where: { OR: [{ projectId }, { canonicalCode: projectId }] }
    });

    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
    }

    if (project.status !== 'REGISTERED') {
      return sendError(
        res,
        req,
        400,
        'INVALID_STATUS',
        'Project Charter hanya dapat diterbitkan untuk proyek yang telah berstatus REGISTERED'
      );
    }

    const esc = (str) => String(str ?? '-')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

    const formattedAmount = Math.round(Number(project.indicativeValue || 0))
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const rupiah = `Rp ${formattedAmount}`;

    const tglCetak = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });

    const cmds = [];
    cmds.push('0.043 0.075 0.141 rg');
    cmds.push('40 735 515 65 re f');
    cmds.push('1 1 1 rg');
    cmds.push(`BT /F1 8 Tf 55 782 Td (${esc('PT ANAHEIM NIMBUS UNIVERSAL  |  ENTERPRISE RESOURCE PLANNING')}) Tj ET`);
    cmds.push(`BT /F2 15 Tf 55 762 Td (${esc('LEMBAR PENGESAHAN PROJECT CHARTER')}) Tj ET`);
    cmds.push('0.7 0.8 0.9 rg');
    cmds.push(`BT /F1 8 Tf 55 747 Td (${esc('Dokumen Otorisasi & Serah Terima Proyek Kanonis (Modul D-1 Project Intake)')}) Tj ET`);

    cmds.push('0.06 0.46 0.43 rg');
    cmds.push('440 752 100 32 re f');
    cmds.push('1 1 1 rg');
    cmds.push(`BT /F1 7 Tf 452 771 Td (${esc('STATUS: REGISTERED')}) Tj ET`);
    cmds.push(`BT /F2 12 Tf 452 757 Td (${esc('KODE ' + (project.canonicalCode || '-'))}) Tj ET`);

    cmds.push('0.06 0.09 0.16 rg');
    cmds.push(`BT /F2 10 Tf 40 710 Td (${esc('1. IDENTITAS UTAMA PROYEK')}) Tj ET`);
    cmds.push('0.8 0.85 0.9 RG 1 w 40 703 m 555 703 l S');

    const drawRow = (y, label, value, isBoldVal = false) => {
      cmds.push('0.97 0.98 0.99 rg');
      cmds.push(`40 ${y - 6} 165 22 re f`);
      cmds.push('0.90 0.92 0.95 RG 0.5 w');
      cmds.push(`40 ${y - 6} 515 22 re S`);
      cmds.push('0.39 0.45 0.55 rg');
      cmds.push(`BT /F2 9 Tf 48 ${y + 2} Td (${esc(label)}) Tj ET`);
      cmds.push('0.06 0.09 0.16 rg');
      cmds.push(`BT /${isBoldVal ? 'F2' : 'F1'} 9.5 Tf 215 ${y + 2} Td (${esc(value)}) Tj ET`);
    };

    drawRow(675, 'Nama Proyek', project.projectName, true);
    drawRow(653, 'Kode Kanonis Resmi', project.canonicalCode || '—', true);
    drawRow(631, 'ID Unik Proyek (UUID v7)', project.projectId, false);
    drawRow(609, 'Instansi Klien Pemesan', `${project.clientName || '—'} (${project.clientId || '—'})`, false);

    cmds.push('0.06 0.09 0.16 rg');
    cmds.push(`BT /F2 10 Tf 40 578 Td (${esc('2. PARAMETER ADMINISTRATIF, KOMERSIAL & PENANGGUNG JAWAB')}) Tj ET`);
    cmds.push('0.8 0.85 0.9 RG 1 w 40 571 m 555 571 l S');

    drawRow(543, 'Account Manager (AM)', `${project.amName || 'Fikri Lazuardi Fadilla (AM)'}`, false);
    drawRow(521, 'Project Manager (PM)', `${project.pmName || 'Sandy Walsh'}`, true);
    drawRow(499, 'Estimasi Periode Proyek', `${project.startDate || '—'}  s.d.  ${project.targetEndDate || '—'}`, false);
    drawRow(477, 'Nilai Indikatif Proyek', rupiah, true);

    cmds.push('0.06 0.09 0.16 rg');
    cmds.push(`BT /F2 10 Tf 40 446 Td (${esc('3. STATUS KELENGKAPAN DOKUMEN SERAH TERIMA (WI-01 & PO)')}) Tj ET`);
    cmds.push('0.8 0.85 0.9 RG 1 w 40 439 m 555 439 l S');

    drawRow(411, 'Dokumen Standar WI-01', project.documentsComplete ? 'LENGKAP (RKS, SPK, Kontrak, KAK, SOW Terverifikasi)' : 'BELUM LENGKAP', true);
    drawRow(389, 'Status Dokumen PO Fisik', project.poReceived ? 'PO FISIK TERVERIFIKASI (Penagihan D-2 Terbuka)' : 'BELUM ADA PO FISIK (Penagihan D-2 Diblokir Sementara)', true);

    cmds.push('0.94 0.97 1.0 rg');
    cmds.push('0.75 0.85 0.98 RG 0.8 w');
    cmds.push('40 315 515 52 re B');
    cmds.push('0.1 0.25 0.45 rg');
    cmds.push(`BT /F2 9 Tf 52 350 Td (${esc('PERNYATAAN PENGESAHAN SERAH TERIMA (HANDOVER):')}) Tj ET`);
    cmds.push(`BT /F1 8.5 Tf 52 336 Td (${esc('Dengan diterbitkannya Project Charter ini, proyek dinyatakan resmi terdaftar (REGISTERED) di dalam')}) Tj ET`);
    cmds.push(`BT /F1 8.5 Tf 52 324 Td (${esc('sistem ERP PT Anaheim Nimbus Universal dan wewenang pelaksanaan diserahkan kepada Project Manager.')}) Tj ET`);

    cmds.push('0.90 0.92 0.95 RG 0.7 w');
    cmds.push('40 175 245 115 re S');
    cmds.push('0.39 0.45 0.55 rg');
    cmds.push(`BT /F1 8.5 Tf 55 272 Td (${esc('Diserahkan oleh (Inisiator Komersial):')}) Tj ET`);
    cmds.push('0.06 0.46 0.43 rg');
    cmds.push(`BT /F2 8 Tf 55 230 Td (${esc('[ TERTANDA SECARA DIGITAL - SISTEM ERP ]')}) Tj ET`);
    cmds.push('0.06 0.09 0.16 rg');
    cmds.push(`BT /F2 10 Tf 55 198 Td (${esc(project.amName || 'Fikri Lazuardi Fadilla (AM)')}) Tj ET`);
    cmds.push('0.39 0.45 0.55 rg');
    cmds.push(`BT /F1 8 Tf 55 185 Td (${esc('Account Manager (AM)')}) Tj ET`);

    cmds.push('0.90 0.92 0.95 RG 0.7 w');
    cmds.push('310 175 245 115 re S');
    cmds.push('0.39 0.45 0.55 rg');
    cmds.push(`BT /F1 8.5 Tf 325 272 Td (${esc('Diterima & Disahkan oleh (Pelaksana):')}) Tj ET`);
    cmds.push('0.06 0.46 0.43 rg');
    cmds.push(`BT /F2 8 Tf 325 230 Td (${esc('[ DISETUJUI & DIREKONSILIASI - PM ]')}) Tj ET`);
    cmds.push('0.06 0.09 0.16 rg');
    cmds.push(`BT /F2 10 Tf 325 198 Td (${esc(project.pmName || 'Sandy Walsh')}) Tj ET`);
    cmds.push('0.39 0.45 0.55 rg');
    cmds.push(`BT /F1 8 Tf 325 185 Td (${esc('Project Manager (PM)')}) Tj ET`);

    cmds.push('0.85 0.88 0.92 RG 0.5 w 40 70 m 555 70 l S');
    cmds.push('0.55 0.60 0.68 rg');
    cmds.push(`BT /F1 8 Tf 40 55 Td (${esc('Dicetak otomatis oleh Modul D-1 (Project Intake) - PT Anaheim Nimbus Universal pada ' + tglCetak)}) Tj ET`);
    cmds.push(`BT /F2 8 Tf 485 55 Td (${esc('Halaman 1 / 1')}) Tj ET`);

    const streamContent = cmds.join('\n');
    const objects = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
      `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
    ];

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += obj;
    }
    const xrefOffset = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    const pdfBuffer = Buffer.from(pdf, 'utf8');

    const fileName = `Project_Charter_${project.canonicalCode || project.projectId}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

// 4. DELETE /api/v1/projects/:projectId - Hapus Draf (BR-03: AM & DRAFT, Audit Tetap Utuh)
router.delete('/projects/:projectId', requireAuth, async (req, res, next) => {
  try {
    const { projectId } = req.params;

    const project = await prisma.project.findFirst({
      where: { OR: [{ projectId }, { canonicalCode: projectId }] }
    });

    if (!project) {
      return sendError(res, req, 404, 'PROJECT_NOT_FOUND', `Proyek dengan ID ${projectId} tidak ditemukan`);
    }

    const beforeSnapshot = buildProjectSnapshot(project);

    if (req.actor.actorRole !== 'AM') {
      const reason = `Peran ${req.actor.actorRole} ditolak menghapus draf proyek (hanya AM yang berwenang).`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'DELETE_DRAFT',
        reason,
        beforeState: beforeSnapshot
      });
      return sendError(res, req, 403, 'FORBIDDEN_ROLE', reason, {
        actorRole: req.actor.actorRole,
        allowedRoles: ['AM']
      });
    }

    if (project.status !== 'DRAFT') {
      const reason = `Proyek berstatus ${project.status} tidak dapat dihapus. Hanya proyek berstatus DRAFT yang dapat dibatalkan.`;
      await recordRejectedAudit(req, {
        projectId: project.projectId,
        objectId: project.projectId,
        action: 'DELETE_DRAFT',
        reason,
        beforeState: beforeSnapshot
      });
      return sendError(res, req, 400, 'CANNOT_DELETE_ACTIVE_PROJECT', reason, {
        currentStatus: project.status,
        allowedStatus: 'DRAFT'
      });
    }

    const auditEvent = await prisma.$transaction(async (tx) => {
      await tx.projectAuditLog.updateMany({
        where: { projectId: project.projectId },
        data: { projectId: null }
      });
      await tx.projectDocument.deleteMany({ where: { projectId: project.projectId } });
      await tx.project.delete({ where: { projectId: project.projectId } });

      return writeAuditLog(tx, {
        projectId: null,
        objectId: project.projectId,
        action: 'DELETE_DRAFT',
        beforeState: beforeSnapshot,
        afterState: null,
        outcome: 'SUCCESS',
        reason: `Draf proyek "${project.projectName}" dibatalkan & dihapus oleh AM (${req.actor.actorName}). Jejak audit tetap disimpan.`
      }, req);
    });

    return res.status(200).json({
      message: `Draf proyek ${project.canonicalCode || project.projectId} berhasil dihapus permanen`,
      eventId: auditEvent.eventId,
      correlationId: req.correlationId,
      data: {
        projectId: project.projectId,
        canonicalCode: project.canonicalCode,
        projectName: project.projectName
      }
    });
  } catch (err) {
    return handleRouteError(err, req, res, next);
  }
});

module.exports = router;
