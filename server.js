// server.js - Entry Point Aplikasi Modul D-1
const express = require('express');
const cors = require('cors');
const path = require('path');

const { requestContext } = require('./src/middleware/requestContext');
const { authContext } = require('./src/middleware/authContext');
const { AuditWriteError } = require('./src/auditService');

const mockService = require('./src/mockService');
const auditRoutes = require('./src/auditRoutes');
const projectRoutes = require('./src/projectRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware Global
app.use(cors({
  exposedHeaders: ['X-Correlation-Id', 'X-Service-Name', 'X-Service-Version']
}));
app.use(express.json());
app.use(requestContext);
app.use(authContext);
app.use(express.static(path.join(__dirname, 'public')));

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

// Ekspor app agar dapat dipakai ulang oleh skrip uji (Fase 3)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`Aplikasi D-1 Project Intake Aktif di Port ${PORT}`);
    console.log(`Web UI Dasbor : http://localhost:${PORT}`);
    console.log(`REST API Proyek: http://localhost:${PORT}/api/v1/projects`);
    console.log(`REST API Audit : http://localhost:${PORT}/api/v1/audit-logs`);
    console.log(`====================================================`);
  });
}

module.exports = app;