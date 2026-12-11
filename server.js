// server.js - Entry Point Aplikasi Modul D-1
const fs = require('fs');
const path = require('path');

// Muat berkas .env saat jalan lokal (tidak menimpa Environment Variables dari SnapDeploy)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const express = require('express');
const cors = require('cors');
const prisma = require('./src/prisma');

const { requestContext, SERVICE_NAME, SERVICE_VERSION } = require('./src/middleware/requestContext');
const { authContext, isDemoTokensAllowed } = require('./src/middleware/authContext');
const { AuditWriteError } = require('./src/auditService');

const mockService = require('./src/mockService');
const auditRoutes = require('./src/auditRoutes');
const projectRoutes = require('./src/projectRoutes');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Middleware Global
app.use(cors({
  exposedHeaders: ['X-Correlation-Id', 'X-Service-Name', 'X-Service-Version']
}));
app.use(express.json());
app.use(requestContext);
app.use(authContext);
app.use(express.static(path.join(__dirname, 'public')));

// Health Check (untuk SnapDeploy & verifikasi kesiapan konsumen D-1)
app.get('/api/v1/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({
      status: 'ok',
      service: SERVICE_NAME || 'd1-project-intake',
      version: SERVICE_VERSION || '0.3.0',
      database: 'connected',
      allowDemoTokens: isDemoTokensAllowed(),
      upstreams: {
        f1Configured: Boolean(process.env.F1_API_URL),
        f2Configured: Boolean(process.env.F2_API_URL),
        f6Configured: Boolean(process.env.F6_API_URL)
      },
      correlationId: req.correlationId
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      service: SERVICE_NAME || 'd1-project-intake',
      database: 'disconnected',
      message: 'Gagal terhubung ke basis data PostgreSQL.',
      correlationId: req.correlationId
    });
  }
});

// Pemasangan Rute API
app.use('/api/v1', mockService);
app.use('/api/v1', auditRoutes);
app.use('/api/v1', projectRoutes);

// Global Error Handler (Termasuk AuditWriteError / Rollback AU-05)
app.use((err, req, res, next) => {
  console.error(`[API] [${req.correlationId || '-'}] Gagal memproses permintaan:`, err.message);
  if (res.headersSent) return next(err);

  if (err instanceof AuditWriteError || err.code === 'AUDIT_WRITE_FAILED') {
    return res.status(503).json({
      code: 'AUDIT_WRITE_FAILED',
      message: err.message,
      rolledBack: true,
      correlationId: req.correlationId
    });
  }

  return res.status(500).json({
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Terjadi kesalahan internal',
    correlationId: req.correlationId
  });
});

// Ekspor app agar dapat dipakai ulang oleh skrip uji
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`====================================================`);
    console.log(`Aplikasi D-1 Project Intake Aktif di Port ${PORT}`);
    console.log(`Web UI Dasbor : http://localhost:${PORT}`);
    console.log(`Health Check  : http://localhost:${PORT}/api/v1/health`);
    console.log(`REST API Proyek: http://localhost:${PORT}/api/v1/projects`);
    console.log(`REST API Audit : http://localhost:${PORT}/api/v1/audit-logs`);
    console.log(`====================================================`);
  });
}

module.exports = app;