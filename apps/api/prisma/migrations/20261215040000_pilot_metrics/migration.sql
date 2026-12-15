-- Existing lessons have no reliable time of assignment. Do not backfill with deployment time.
ALTER TABLE "Lesson" ADD COLUMN "createdAt" TIMESTAMP(3);
ALTER TABLE "Lesson" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "AiRequest" ADD COLUMN "generatedAt" TIMESTAMP(3),
                         ADD COLUMN "edited" BOOLEAN NOT NULL DEFAULT false;
