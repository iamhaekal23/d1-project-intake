// scripts/seed.js - Seeder Idempotent (PM Proyek murni dari F-2, Auth/Audit dari F-1, Klien dari F-6)
const prisma = require('../src/prisma');
const pkg = require('../package.json');

const SERVICE_NAME = pkg.name || 'd1-project-intake';
const SERVICE_VERSION = pkg.version || '0.3.0';

// 1. Referensi Master SDM (F-2: database/schema.sql) — untuk penunjukan AM & PM pada Proyek
const F2_AM = {
  employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a97', // SDM-2026-108 (Account Manager)
  name: 'Account Manager'
};

const F2_PM_SANDY = {
  employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a01', // SDM-2026-001 (Sandy Walsh - Project Manager)
  name: 'Sandy Walsh'
};

const F2_PM_UJI = {
  employeeId: '01929b4a-5f10-7a22-9d44-3c8f1b2e7a98', // SDM-2026-109 (PM Uji - Project Manager F-2, sinkron akun F-1 pm.uji)
  name: 'PM Uji'
};

// 2. Referensi Akun Autentikasi (F-1: seed/seed-accounts.json) — khusus pelaku login di Audit Log
const F1_AUTH_AM = {
  accountId: '01929b4a-d456-72aa-8c67-5f6a708192a3', // account.manager (roleCode: AM)
  name: 'Account Manager'
};

const F1_AUTH_PM = {
  accountId: '01929b4a-e567-73bb-8c78-6a7b8c9d0e14', // pm.uji (roleCode: PM)
  name: 'PM Uji'
};

// 3. Referensi Klien Aktif (F-6: database/seeders/ClientSeeder.php)
const F6_CLIENTS = {
  CLI_001: { clientId: 'CLI-001', clientName: 'PT Maju Jaya' },
  CLI_002: { clientId: 'CLI-002', clientName: 'CV Sinar Abadi' },
  CLI_003: { clientId: 'CLI-003', clientName: 'PT Nusantara Tech' }
};

const SEED_PROJECTS = [
  // 1. REGISTERED — Acuan utama konsumen D-2, E-2, E-3, E-5, D-3
  {
    projectId: '01924b1e-7f32-7a81-9b12-45e8a1234567',
    canonicalCode: '202601',
    projectName: 'Implementasi Sistem ERP Cloud Phase 1',
    clientId: F6_CLIENTS.CLI_001.clientId,
    clientName: F6_CLIENTS.CLI_001.clientName,
    amEmployeeId: F2_AM.employeeId,
    amName: F2_AM.name,
    pmEmployeeId: F2_PM_UJI.employeeId,
    pmName: F2_PM_UJI.name,
    startDate: '2026-03-01',
    targetEndDate: '2026-08-31',
    indicativeValue: 950000000,
    documentsComplete: true,
    poReceived: true,
    status: 'REGISTERED',
    rejectionNotes: null,
    createdAt: new Date('2026-02-15T08:30:00+07:00'),
    updatedAt: new Date('2026-02-18T10:00:00+07:00'),
    logs: [
      {
        auditLogId: 'LOG-202601-01',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'CREATE_DRAFT',
        details: `Draf proyek dibuat oleh AM (${F2_AM.name})`,
        beforeState: null,
        afterState: { status: 'DRAFT', canonicalCode: null },
        correlationId: 'seed-202601-01',
        timestamp: new Date('2026-02-15T08:30:00+07:00')
      },
      {
        auditLogId: 'LOG-202601-02',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'HANDOVER',
        details: `AM mengajukan berkas handover ke PM (${F2_PM_UJI.name})`,
        beforeState: { status: 'DRAFT' },
        afterState: { status: 'UNDER_REVIEW' },
        correlationId: 'seed-202601-02',
        timestamp: new Date('2026-02-16T09:15:00+07:00')
      },
      {
        auditLogId: 'LOG-202601-03',
        actorUserId: F1_AUTH_PM.accountId,
        actorName: F1_AUTH_PM.name,
        actorRole: 'PM',
        action: 'APPROVE_HANDOVER',
        details: `PM (${F2_PM_UJI.name}) menyetujui handover. Kode resmi 202601 diterbitkan.`,
        beforeState: { status: 'UNDER_REVIEW', canonicalCode: null },
        afterState: { status: 'REGISTERED', canonicalCode: '202601', poReceived: true },
        correlationId: 'seed-202601-03',
        timestamp: new Date('2026-02-18T10:00:00+07:00')
      }
    ]
  },

  // 2. UNDER_REVIEW — Siap diuji verifikasi PM, refresh E-3, tolak 409 E-5, & PO=false D-2
  {
    projectId: '01924b1e-7f32-7a81-9b12-45e8a1234002',
    canonicalCode: null,
    projectName: 'Integrasi Sistem Gudang & Otomasi Logistik',
    clientId: F6_CLIENTS.CLI_002.clientId,
    clientName: F6_CLIENTS.CLI_002.clientName,
    amEmployeeId: F2_AM.employeeId,
    amName: F2_AM.name,
    pmEmployeeId: F2_PM_SANDY.employeeId,
    pmName: F2_PM_SANDY.name,
    startDate: '2026-11-01',
    targetEndDate: '2027-05-30',
    indicativeValue: 1250000000,
    documentsComplete: true,
    poReceived: false,
    status: 'UNDER_REVIEW',
    rejectionNotes: null,
    createdAt: new Date('2026-10-18T09:15:00+07:00'),
    updatedAt: new Date('2026-10-18T09:15:00+07:00'),
    logs: [
      {
        auditLogId: 'LOG-202602-01',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'CREATE_DRAFT',
        details: `Draf proyek dibuat oleh AM (${F2_AM.name})`,
        beforeState: null,
        afterState: { status: 'DRAFT', canonicalCode: null },
        correlationId: 'seed-202602-01',
        timestamp: new Date('2026-10-18T08:00:00+07:00')
      },
      {
        auditLogId: 'LOG-202602-02',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'HANDOVER',
        details: `Diajukan ke PM (${F2_PM_SANDY.name}) untuk verifikasi dokumen`,
        beforeState: { status: 'DRAFT' },
        afterState: { status: 'UNDER_REVIEW' },
        correlationId: 'seed-202602-02',
        timestamp: new Date('2026-10-18T09:15:00+07:00')
      }
    ]
  },

  // 3. REVISI_HANDOVER — Contoh penolakan PM (>= 20 karakter)
  {
    projectId: '01924b1e-7f32-7a81-9b12-45e8a1234003',
    canonicalCode: null,
    projectName: 'Revitalisasi Infrastruktur Jaringan Kantor Pusat',
    clientId: F6_CLIENTS.CLI_003.clientId,
    clientName: F6_CLIENTS.CLI_003.clientName,
    amEmployeeId: F2_AM.employeeId,
    amName: F2_AM.name,
    pmEmployeeId: F2_PM_SANDY.employeeId,
    pmName: F2_PM_SANDY.name,
    startDate: '2026-11-10',
    targetEndDate: '2027-03-31',
    indicativeValue: 320000000,
    documentsComplete: false,
    poReceived: false,
    status: 'REVISI_HANDOVER',
    rejectionNotes: 'Mohon lengkapi berkas rincian spesifikasi teknis pada dokumen KAK dan konfirmasi ulang jadwal pelaksanaan dengan pihak klien.',
    createdAt: new Date('2026-10-19T10:00:00+07:00'),
    updatedAt: new Date('2026-10-20T16:00:00+07:00'),
    logs: [
      {
        auditLogId: 'LOG-202603-01',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'CREATE_DRAFT',
        details: `Draf proyek dibuat oleh AM (${F2_AM.name})`,
        beforeState: null,
        afterState: { status: 'DRAFT', canonicalCode: null },
        correlationId: 'seed-202603-01',
        timestamp: new Date('2026-10-19T10:00:00+07:00')
      },
      {
        auditLogId: 'LOG-202603-02',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'HANDOVER',
        details: `Diajukan ke PM (${F2_PM_SANDY.name})`,
        beforeState: { status: 'DRAFT' },
        afterState: { status: 'UNDER_REVIEW' },
        correlationId: 'seed-202603-02',
        timestamp: new Date('2026-10-20T11:00:00+07:00')
      },
      {
        auditLogId: 'LOG-202603-03',
        actorUserId: F1_AUTH_PM.accountId,
        actorName: F1_AUTH_PM.name,
        actorRole: 'PM',
        action: 'REJECT_HANDOVER',
        details: 'Mohon lengkapi berkas rincian spesifikasi teknis pada dokumen KAK dan konfirmasi ulang jadwal pelaksanaan dengan pihak klien.',
        beforeState: { status: 'UNDER_REVIEW', rejectionNotes: null },
        afterState: {
          status: 'REVISI_HANDOVER',
          rejectionNotes: 'Mohon lengkapi berkas rincian spesifikasi teknis pada dokumen KAK dan konfirmasi ulang jadwal pelaksanaan dengan pihak klien.'
        },
        correlationId: 'seed-202603-03',
        timestamp: new Date('2026-10-20T16:00:00+07:00')
      }
    ]
  },

  // 4. DRAFT — Siap diuji Hapus Draf (BR-03) oleh AM
  {
    projectId: '01924b1e-7f32-7a81-9b12-45e8a1234004',
    canonicalCode: null,
    projectName: 'Pengadaan Jaringan Cabang Regional Jawa Barat',
    clientId: F6_CLIENTS.CLI_001.clientId,
    clientName: F6_CLIENTS.CLI_001.clientName,
    amEmployeeId: F2_AM.employeeId,
    amName: F2_AM.name,
    pmEmployeeId: F2_PM_SANDY.employeeId,
    pmName: F2_PM_SANDY.name,
    startDate: '2026-12-01',
    targetEndDate: '2027-06-30',
    indicativeValue: 850000000,
    documentsComplete: false,
    poReceived: false,
    status: 'DRAFT',
    rejectionNotes: null,
    createdAt: new Date('2026-10-21T08:00:00+07:00'),
    updatedAt: new Date('2026-10-21T08:00:00+07:00'),
    logs: [
      {
        auditLogId: 'LOG-202604-01',
        actorUserId: F1_AUTH_AM.accountId,
        actorName: F1_AUTH_AM.name,
        actorRole: 'AM',
        action: 'CREATE_DRAFT',
        details: `Inisiasi draf proyek baru oleh AM (${F2_AM.name})`,
        beforeState: null,
        afterState: { status: 'DRAFT', canonicalCode: null },
        correlationId: 'seed-202604-01',
        timestamp: new Date('2026-10-21T08:00:00+07:00')
      }
    ]
  }
];

async function main() {
  const isReset = process.argv.includes('--reset');

  if (isReset) {
    console.log('[Seed D-1] Mode --reset aktif: mengosongkan tabel uji...');
    await prisma.projectAuditLog.deleteMany({});
    await prisma.projectDocument.deleteMany({});
    await prisma.temporaryClient.deleteMany({});
    await prisma.project.deleteMany({});
  }

  for (const item of SEED_PROJECTS) {
    const { logs, ...projectData } = item;

    await prisma.project.upsert({
      where: { projectId: projectData.projectId },
      update: projectData,
      create: projectData
    });

    for (const log of logs) {
      const logPayload = {
        auditLogId: log.auditLogId,
        projectId: item.projectId,
        objectId: item.projectId,
        entityType: 'Project',
        actorUserId: log.actorUserId,
        actorName: log.actorName,
        actorRole: log.actorRole,
        authMode: 'SEED_INITIAL',
        action: log.action,
        details: log.details,
        beforeState: log.beforeState ? JSON.stringify(log.beforeState) : null,
        afterState: log.afterState ? JSON.stringify(log.afterState) : null,
        outcome: 'SUCCESS',
        reason: log.details,
        correlationId: log.correlationId,
        serviceName: SERVICE_NAME,
        serviceVersion: SERVICE_VERSION,
        timestamp: log.timestamp
      };

      await prisma.projectAuditLog.upsert({
        where: { auditLogId: log.auditLogId },
        update: logPayload,
        create: logPayload
      });
    }
  }

  console.log('✓ [Seed D-1] Selesai (idempotent): 4 proyek (PM: PM Uji untuk 202601 & Sandy Walsh F-2) + 9 log audit 8 elemen tersinkron.');
}

main()
  .catch((err) => {
    console.error('[Seed D-1] Gagal mengeksekusi seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });