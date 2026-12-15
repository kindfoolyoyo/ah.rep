CREATE TABLE "LessonMaterial" (
  "lessonId" TEXT NOT NULL REFERENCES "Lesson"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "materialId" TEXT NOT NULL REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("lessonId", "materialId")
);
CREATE INDEX "LessonMaterial_materialId_idx" ON "LessonMaterial"("materialId");
-- Only backfill materials already delivered to the same student through this lesson.
INSERT INTO "LessonMaterial" ("lessonId", "materialId", "publishedAt")
SELECT l.id, m.id, MIN(h."createdAt")
FROM "Lesson" l
JOIN "Homework" h ON h."lessonId" = l.id
JOIN "HomeworkMaterial" hm ON hm."homeworkId" = h.id
JOIN "Material" m ON m.id = hm."materialId" AND m."ownerTutorId" = h."tutorId"
JOIN "HomeworkRecipient" r ON r."homeworkId" = h.id AND r."tutorStudentId" = l."tutorStudentId"
WHERE m."publishedAt" IS NOT NULL
GROUP BY l.id, m.id;
