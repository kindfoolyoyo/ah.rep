CREATE TYPE "AiState" AS ENUM ('QUEUED','RUNNING','READY','FAILED','UNKNOWN','DISCARDED','SAVED');
CREATE TABLE "AiRequest" (
  id TEXT PRIMARY KEY,
  "tutorId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientRequestId" TEXT NOT NULL,
  subject TEXT NOT NULL,
  topic TEXT NOT NULL,
  level TEXT NOT NULL,
  kind TEXT NOT NULL,
  state "AiState" NOT NULL DEFAULT 'QUEUED',
  result TEXT,
  "materialId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX "AiRequest_tutorId_clientRequestId_key" ON "AiRequest"("tutorId","clientRequestId");
CREATE INDEX "AiRequest_tutorId_createdAt_idx" ON "AiRequest"("tutorId","createdAt");
CREATE INDEX "AiRequest_state_availableAt_idx" ON "AiRequest"(state,"availableAt");
CREATE INDEX "AiRequest_createdAt_idx" ON "AiRequest"("createdAt");
