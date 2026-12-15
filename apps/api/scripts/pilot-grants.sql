-- Run with psql -v analyst=... as the owner for a dedicated role with no inherited application grants.
GRANT USAGE ON SCHEMA public TO :"analyst";
GRANT SELECT ("tutorId", "studentId", "createdAt", "acceptedAt") ON "Invite" TO :"analyst";
GRANT SELECT (id, "tutorId", "studentId") ON "TutorStudent" TO :"analyst";
GRANT SELECT (id, "tutorStudentId", "createdAt", "completedAt") ON "Lesson" TO :"analyst";
GRANT SELECT (id, "lessonId") ON "Homework" TO :"analyst";
GRANT SELECT (id, "tutorStudentId", "homeworkId", "createdAt") ON "HomeworkRecipient" TO :"analyst";
GRANT SELECT ("recipientId", "submittedAt") ON "Submission" TO :"analyst";
GRANT SELECT ("tutorId", "materialId", "generatedAt", edited) ON "AiRequest" TO :"analyst";
GRANT SELECT (id, "ownerTutorId", "publishedAt") ON "Material" TO :"analyst";
