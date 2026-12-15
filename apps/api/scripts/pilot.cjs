const { PrismaClient, Prisma } = require('@prisma/client')

function ratio(n, total) {
  return { n, total, percent: total ? Math.round(1000 * n / total) / 10 : null }
}

// Only counts and durations leave PostgreSQL. One statement = one consistent snapshot.
async function report(db, from, until, tutors) {
  if (!(from < until) || until > new Date() || !tutors.length || tutors.some(id => !id.trim())) {
    throw new Error('Invalid pilot cohort')
  }
  const [r] = await db.$queryRaw`
    WITH bounds AS (
      SELECT ${from}::timestamptz AT TIME ZONE 'UTC' AS lo,
             ${until}::timestamptz AT TIME ZONE 'UTC' AS hi
    ), invites AS (
      SELECT i."tutorId", i."studentId", i."createdAt", i."acceptedAt", lo, hi
      FROM "Invite" i CROSS JOIN bounds
      WHERE i."tutorId" IN (${Prisma.join(tutors)}) AND i."createdAt" < hi
    ), pairs AS (
      SELECT t.id, min(i."acceptedAt") AS joined, i.hi
      FROM invites i JOIN "TutorStudent" t USING ("tutorId", "studentId")
      WHERE i."acceptedAt" < i.hi
      GROUP BY t.id, i.hi, i.lo
      HAVING min(i."acceptedAt") >= i.lo
    ), first_booking AS (
      SELECT p.id, extract(epoch FROM min(l."createdAt") - p.joined) / 3600 AS hours
      FROM pairs p JOIN "Lesson" l ON l."tutorStudentId" = p.id
      WHERE l."createdAt" >= p.joined AND l."createdAt" < p.hi
      GROUP BY p.id, p.joined
    ), tasks AS (
      SELECT p.id, l.id AS lesson, p.joined, p.hi, r."createdAt" AS issued, l."completedAt" AS done,
             EXISTS (SELECT 1 FROM "Submission" s
                     WHERE s."recipientId" = r.id AND s."submittedAt" < p.hi) AS answered
      FROM pairs p JOIN "HomeworkRecipient" r ON r."tutorStudentId" = p.id
      JOIN "Homework" h ON h.id = r."homeworkId"
      LEFT JOIN "Lesson" l ON l.id = h."lessonId" AND l."tutorStudentId" = p.id
      WHERE r."createdAt" >= p.joined AND r."createdAt" < p.hi
    ), cycles AS (
      SELECT id, hi, joined, min(greatest(done, issued)) - joined AS elapsed
      FROM tasks WHERE done >= joined AND done < hi
      GROUP BY id, lesson, hi, joined
    ), eligible AS (
      SELECT id, bool_or(elapsed >= interval '7 days' AND elapsed < interval '14 days') AS repeated
      FROM cycles WHERE joined + interval '14 days' <= hi
      GROUP BY id HAVING bool_or(elapsed < interval '7 days')
    ), drafts AS (
      SELECT a.edited AND m."publishedAt" < hi AS published
      FROM "AiRequest" a CROSS JOIN bounds
      LEFT JOIN "Material" m ON m.id = a."materialId" AND m."ownerTutorId" = a."tutorId"
      WHERE a."tutorId" IN (${Prisma.join(tutors)}) AND a."generatedAt" >= lo AND a."generatedAt" < hi
    )
    SELECT
      (SELECT count(*)::int FROM invites WHERE "createdAt" >= lo) AS invitations,
      (SELECT count(*)::int FROM invites WHERE "createdAt" >= lo AND "acceptedAt" < hi) AS accepted,
      (SELECT count(*)::int FROM pairs) AS pairs,
      (SELECT count(*)::int FROM first_booking) AS booked,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY hours::float8) FROM first_booking) AS median,
      (SELECT count(DISTINCT id)::int FROM cycles) AS taught,
      (SELECT count(*)::int FROM tasks) AS tasks,
      (SELECT count(*)::int FROM tasks WHERE answered) AS answered,
      (SELECT count(*)::int FROM eligible) AS eligible,
      (SELECT count(*)::int FROM eligible WHERE repeated) AS repeated,
      (SELECT count(*)::int FROM drafts) AS generated,
      (SELECT count(*)::int FROM drafts WHERE published) AS published
  `
  return {
    from, until,
    invitationsAccepted: ratio(r.accepted, r.invitations),
    assigned: ratio(r.booked, r.pairs),
    medianHoursToAssignment: r.median === null ? null : Math.round(r.median * 100) / 100,
    lessonWithHomework: ratio(r.taught, r.pairs),
    homeworkAnswered: ratio(r.answered, r.tasks),
    repeatedNextWeek: ratio(r.repeated, r.eligible),
    editedDraftsPublished: ratio(r.published, r.generated),
  }
}

module.exports = { report }
if (require.main === module) {
  async function run() {
    const { PILOT_DATABASE_URL, PILOT_TUTORS } = process.env
    if (!PILOT_DATABASE_URL || !PILOT_TUTORS) throw new Error()
    const db = new PrismaClient({ datasourceUrl: PILOT_DATABASE_URL, log: [] })
    try {
      const tutors = PILOT_TUTORS.split(',').map(id => id.trim())
      const data = await report(db, new Date(process.argv[2]), new Date(process.argv[3]), tutors)
      console.log(JSON.stringify(data, null, 2))
    } finally { await db.$disconnect() }
  }
  run().catch(() => {
    console.error('Отчёт не построен. Проверьте даты, PILOT_TUTORS и доступ PILOT_DATABASE_URL.')
    process.exitCode = 1
  })
}
