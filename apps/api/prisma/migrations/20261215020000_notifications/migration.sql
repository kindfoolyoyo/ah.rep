CREATE TYPE "NotificationKind" AS ENUM ('SCHEDULED','RESCHEDULED','CANCELLED','ASSIGNED','SUBMITTED','REVIEWED');
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING','SENT','FAILED');
CREATE TABLE "NotificationDelivery" (
  "id" TEXT PRIMARY KEY,
  "recipientId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" "NotificationKind" NOT NULL,
  "eventKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT
);
CREATE UNIQUE INDEX "NotificationDelivery_recipientId_eventKey_key" ON "NotificationDelivery"("recipientId","eventKey");
CREATE INDEX "NotificationDelivery_recipientId_createdAt_idx" ON "NotificationDelivery"("recipientId","createdAt");
CREATE INDEX "NotificationDelivery_status_nextAttemptAt_idx" ON "NotificationDelivery"("status","nextAttemptAt");
