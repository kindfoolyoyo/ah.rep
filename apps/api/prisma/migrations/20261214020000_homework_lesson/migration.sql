CREATE TABLE "Lesson" (
  "id" TEXT PRIMARY KEY,
  "tutorStudentId" TEXT NOT NULL REFERENCES "TutorStudent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "subject" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "Lesson_tutorStudentId_startsAt_idx" ON "Lesson"("tutorStudentId", "startsAt");
ALTER TABLE "Homework" ADD COLUMN "lessonId" TEXT REFERENCES "Lesson"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Homework_lessonId_idx" ON "Homework"("lessonId");
