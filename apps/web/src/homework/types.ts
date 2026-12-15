// Ответы API модуля ДЗ (apps/api/src/homework). Даты приходят строками ISO.

export type HomeworkStatus = 'assigned' | 'overdue' | 'submitted' | 'reviewed'

export type StoredFile = { id: string; name: string; mediaType: string; sizeBytes: number }

export type Material = { id: string; title: string; subject: string; body: string | null; locked: boolean; createdAt: string; files: StoredFile[] }

export type StudentOption = { id: string; name: string }

export type Attempt = {
  id: string; attemptNumber: number; body: string | null; submittedAt: string
  feedback: string | null; grade: string | null; reviewedAt: string | null; files: StoredFile[]
}

export type TutorHomeworkItem = {
  lesson?: { id: string; startsAt: string } | null
  id: string; title: string; subject: string; dueAt: string | null; createdAt: string
  students: string[]; counts: Record<HomeworkStatus, number>
}

export type TutorHomeworkDetail = {
  lesson?: { id: string; startsAt: string } | null
  id: string; title: string; subject: string; instructions: string; dueAt: string | null; createdAt: string
  materials: Material[]
  recipients: { id: string; student: StudentOption; status: HomeworkStatus; attempts: Attempt[] }[]
}

export type StudentHomeworkItem = {
  lesson?: { id: string; startsAt: string } | null
  id: string; title: string; subject: string; tutor: StudentOption; dueAt: string | null; assignedAt: string
  status: HomeworkStatus; attempts: number
}

export type StudentHomeworkDetail = {
  lesson?: { id: string; startsAt: string } | null
  id: string; title: string; subject: string; instructions: string; dueAt: string | null; assignedAt: string
  tutor: StudentOption; status: HomeworkStatus
  materials: Omit<Material, 'locked'>[]
  attempts: Attempt[]
}

export type NewMaterial = { title: string; subject: string; body?: string; fileIds: string[] }
export type NewHomework = { lessonId?: string; title: string; subject: string; instructions: string; dueAt: string | null; materialIds: string[]; studentIds: string[]; clientRequestId: string }
export type NewSubmission = { body: string; fileIds: string[]; clientRequestId: string }

export type FieldError = { field: string; message: string }

export class ApiError extends Error {
  status: number
  errors: FieldError[]
  constructor(status: number, message: string, errors: FieldError[] = []) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

export interface HomeworkApi {
  // репетитор
  materials(): Promise<Material[]>
  createMaterial(input: NewMaterial): Promise<Material>
  archiveMaterial(id: string): Promise<void>
  students(): Promise<StudentOption[]>
  tutorHomework(): Promise<TutorHomeworkItem[]>
  tutorHomeworkDetail(id: string): Promise<TutorHomeworkDetail>
  createHomework(input: NewHomework): Promise<TutorHomeworkDetail>
  review(submissionId: string, input: { feedback: string; grade: string }): Promise<Attempt>
  // ученик
  studentHomework(): Promise<StudentHomeworkItem[]>
  studentHomeworkDetail(id: string): Promise<StudentHomeworkDetail>
  submit(recipientId: string, input: NewSubmission): Promise<Attempt>
  // файлы
  upload(file: File): Promise<StoredFile>
  downloadUrl(file: StoredFile): string
}

export type LessonCard = {
  boardUrl: string | null; completedAt: string | null; canComplete: boolean
  tutor: { id: string; displayName: string }
  student: { id: string; displayName: string }
  materials: Pick<Material, "id" | "title">[]
  durationMinutes: number; meetingUrl: string | null; version: number
  status: "PLANNED" | "COMPLETED" | "CANCELLED"; cancelledAt: string | null
  id: string; subject: string; startsAt: string
  participant: { id: string; displayName: string }
  homeworks: { title: string }[]
}
