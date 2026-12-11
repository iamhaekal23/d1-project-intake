-- CreateTable
CREATE TABLE "Project" (
    "projectId" TEXT NOT NULL,
    "canonicalCode" TEXT,
    "projectName" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT,
    "amEmployeeId" TEXT NOT NULL,
    "amName" TEXT,
    "pmEmployeeId" TEXT,
    "pmName" TEXT,
    "startDate" TEXT NOT NULL,
    "targetEndDate" TEXT NOT NULL,
    "indicativeValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "poReceived" BOOLEAN NOT NULL DEFAULT false,
    "documentsComplete" BOOLEAN NOT NULL DEFAULT false,
    "rejectionNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "ProjectDocument" (
    "documentId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "documentType" TEXT NOT NULL,
    "fileTitle" TEXT NOT NULL,
    "fileUri" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectDocument_pkey" PRIMARY KEY ("documentId")
);

-- CreateTable
CREATE TABLE "ProjectAuditLog" (
    "auditLogId" TEXT NOT NULL,
    "projectId" TEXT,
    "objectId" TEXT NOT NULL DEFAULT '',
    "entityType" TEXT NOT NULL DEFAULT 'Project',
    "actorUserId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL DEFAULT '',
    "actorRole" TEXT NOT NULL DEFAULT 'SYSTEM',
    "authMode" TEXT NOT NULL DEFAULT 'DEMO_LOCAL',
    "action" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "beforeState" TEXT,
    "afterState" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'SUCCESS',
    "reason" TEXT,
    "correlationId" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT,
    "serviceName" TEXT NOT NULL DEFAULT 'd1-project-intake',
    "serviceVersion" TEXT NOT NULL DEFAULT '0.3.0',
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectAuditLog_pkey" PRIMARY KEY ("auditLogId")
);

-- CreateTable
CREATE TABLE "TemporaryClient" (
    "tempClientId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "syncStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TemporaryClient_pkey" PRIMARY KEY ("tempClientId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Project_canonicalCode_key" ON "Project"("canonicalCode");

-- CreateIndex
CREATE INDEX "Project_status_idx" ON "Project"("status");

-- CreateIndex
CREATE INDEX "ProjectDocument_projectId_idx" ON "ProjectDocument"("projectId");

-- CreateIndex
CREATE INDEX "ProjectAuditLog_projectId_idx" ON "ProjectAuditLog"("projectId");

-- CreateIndex
CREATE INDEX "ProjectAuditLog_objectId_idx" ON "ProjectAuditLog"("objectId");

-- CreateIndex
CREATE INDEX "ProjectAuditLog_correlationId_idx" ON "ProjectAuditLog"("correlationId");

-- CreateIndex
CREATE INDEX "ProjectAuditLog_action_idx" ON "ProjectAuditLog"("action");

-- CreateIndex
CREATE INDEX "ProjectAuditLog_outcome_idx" ON "ProjectAuditLog"("outcome");

-- CreateIndex
CREATE INDEX "ProjectAuditLog_idempotencyKey_idx" ON "ProjectAuditLog"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAuditLog" ADD CONSTRAINT "ProjectAuditLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("projectId") ON DELETE SET NULL ON UPDATE CASCADE;
