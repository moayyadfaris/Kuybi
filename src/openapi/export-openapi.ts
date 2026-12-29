/**
 * Writes the public OpenAPI document to docs/api/openapi.json (`npm run openapi:export`).
 *
 * Runs offline: in preview mode Nest reads the controllers without creating providers, so
 * nothing connects to Postgres or Redis. Run the compiled file, not ts-node: `nest build`
 * applies the Swagger plugin that documents the DTO fields.
 */
import { NestFactory } from '@nestjs/core'
import { RAW_PATHS } from '@shared/utils/raw-paths'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { buildOpenApiDocument, toPublicDocument } from './build-openapi'

const OUTPUT = join(process.cwd(), 'docs/api/openapi.json')

// Importing AppModule validates the environment. Fixed values, whatever the shell or .env
// says, so the output is the same everywhere; the ports are ones nothing listens on.
Object.assign(process.env, {
  NODE_ENV: 'test',
  CORS_ORIGIN: 'http://localhost',
  DB_HOST: '127.0.0.1',
  DB_PORT: '1',
  REDIS_HOST: '127.0.0.1',
  REDIS_PORT: '1',
  JWT_SECRET: 'openapi-export-placeholder-not-a-real-secret'
})

async function exportOpenApi(): Promise<void> {
  // After the assignments above; a static import would run before them
  const { AppModule } = await import('../app.module')

  const app = await NestFactory.create(AppModule, {
    preview: true,
    abortOnError: false,
    logger: ['error']
  })
  // As in configureApp(), which needs providers that preview mode does not create
  app.setGlobalPrefix('api', { exclude: RAW_PATHS })

  const document = toPublicDocument(buildOpenApiDocument(app, 'http://localhost:4040'))
  writeFileSync(OUTPUT, `${JSON.stringify(document, null, 2)}\n`)
}

exportOpenApi().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  }
)
