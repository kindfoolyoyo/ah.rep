import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'

async function bootstrap() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
  const production = process.env.NODE_ENV === 'production'
  if (production && (!process.env.WEB_ORIGIN?.startsWith('https://') || !process.env.FILES_DIR?.startsWith('/'))) {
    throw new Error('Production requires an HTTPS WEB_ORIGIN and absolute FILES_DIR')
  }
  // Suppress framework exception payloads, including ORM arguments, in the pilot journal.
  const app = await NestFactory.create(AppModule, production ? {
    logger: {
      log() {},
      warn() { console.warn('REP application warning') },
      error() { console.error('REP application error') },
    },
  } : {})
  app.setGlobalPrefix('api')
  app.enableShutdownHooks()
  await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1')
}

void bootstrap().catch(() => {
  console.error('REP startup failed. Check configuration and database availability.')
  process.exit(1)
})
