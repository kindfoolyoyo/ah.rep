# Модуль ДЗ

Сценарий: репетитор загружает файлы в «Материалы к ДЗ» → создаёт ДЗ и отправляет выбранным активным ученикам → ученик видит его в разделе «ДЗ» (предмет → репетитор), скачивает материалы, сдаёт ответ текстом и/или файлами → репетитор пишет комментарий и оценку к попытке.

Отличия от MVP-architecture.md, о которых нужно договориться:
- ДЗ рассылается выбранным ученикам, а не привязывается к занятию: модуля Lessons пока нет. Позже можно добавить в `Homework` необязательное поле `lessonId`.
- Кроме PDF/JPG/PNG принимаются Word и PowerPoint (`doc`, `docx`, `ppt`, `pptx`): так договорились в команде. Список задаётся в `homework.rules.ts`.
- Файлы загружаются через API (multipart) в `FileStorage`. Сейчас это локальный диск, позже — S3 с подписанными ссылками (§7). Сервисы при этом менять не нужно.

## Файлы

| Файл | Что внутри |
|---|---|
| `homework.rules.ts` | Проверка полей, файлов (расширение, размер, реальные первые байты), вычисление статуса. Без зависимостей, покрыто тестами |
| `homework.service.ts` | Рассылка, списки, проверка, сдача попыток. Идемпотентность через `clientRequestId` |
| `materials.service.ts` | Библиотека: материал, уже выданный в ДЗ, не редактируется (только копия) |
| `files.service.ts`, `file-storage.ts` | Загрузка, квоты (1 ГБ у репетитора, 200 МБ у ученика), скачивание с проверкой прав |
| `homework.controller.ts` | REST-эндпоинты (ниже) |
| `../../prisma/homework.prisma` | Модели: File, Material, Homework, HomeworkRecipient, Submission и связующие |
| `../../prisma/_shared-stub.prisma` | Временные User и TutorStudent, пока нет модулей Auth и Tutoring |

## API (под глобальным префиксом `/api`)

| Метод | Путь | Кто | Что делает |
|---|---|---|---|
| POST | `/files` | все | Загрузить файл (`multipart`, поле `file`) → `{ id, name, mediaType, sizeBytes }` |
| GET | `/files/:id/download` | все | Скачать, если есть права |
| GET / POST | `/materials` | репетитор | Библиотека / новый материал `{ title, subject, body?, fileIds }` |
| PATCH / DELETE | `/materials/:id` | репетитор | Правка (если ещё не выдан) / убрать из библиотеки |
| POST | `/materials/:id/copy` | репетитор | Копия для редактирования |
| GET | `/tutor/students` | репетитор | Активные ученики для выбора получателей |
| GET / POST | `/tutor/homework` | репетитор | Выданные ДЗ со сводкой / новое ДЗ `{ title, subject, instructions, dueAt?, materialIds, studentIds, clientRequestId }` |
| GET | `/tutor/homework/:id` | репетитор | ДЗ, статусы учеников и все попытки |
| POST | `/tutor/submissions/:id/feedback` | репетитор | `{ feedback, grade }` к попытке |
| GET | `/student/homework` | ученик | Все ДЗ (плоский список, интерфейс группирует) |
| GET | `/student/homework/:id` | ученик | Задание, материалы, мои попытки с комментариями |
| POST | `/student/homework/:id/submissions` | ученик | Новая попытка `{ body?, fileIds, clientRequestId }` |

Ошибки проверки полей: `400 { errors: [{ field, message }] }`.

## Подключение

Скелет `apps/api` пока пустой, поэтому модуль ожидает:
1. `database/database.service.ts` экспортирует `DatabaseService extends PrismaClient`, а `DatabaseModule` экспортирует его.
2. `AppModule` импортирует `HomeworkModule`, в `main.ts` задан `app.setGlobalPrefix('api')`.
3. Guard модуля Auth кладёт в `request.user` объект `{ id, role: 'TUTOR' | 'STUDENT' }` (см. `current-user.ts`). Пока его нет, все запросы получают 401.
4. В `schema.prisma` есть `generator` и `datasource`, а `prisma.config.ts` указывает на папку `prisma/` (схема из нескольких файлов).
5. Зависимости: `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@prisma/client`, `prisma`, в dev — `@types/express`, `@types/multer`. Переменная `FILES_DIR` задаёт папку для файлов (по умолчанию `var/files`, её нужно добавить в `.gitignore`).

Тесты правил: `node --experimental-strip-types --test test/homework.rules.test.ts` (когда появится `apps/api/package.json`). Тест лежит в `test/`, а не в `src/`, чтобы `nest build` его не собирал.

## Что дальше
- Уведомления ученику о новом ДЗ и репетитору о сдаче (места помечены `TODO(Notifications)`).
- Антивирусная проверка файла перед статусом READY и переход на S3.
- CSRF-защита изменяющих запросов — общая с модулем Auth.
