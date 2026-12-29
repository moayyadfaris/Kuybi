import { INestApplication } from '@nestjs/common'
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger'

import { addProblemResponses } from '@core/http/openapi-problems'

/** Endpoints that exist for development or for Prometheus, not for API clients */
const NON_PUBLIC_PATHS = [
  '/metrics',
  '/api/v1/email-test',
  '/api/v1/email-queue-test',
  '/api/sentry-test'
]

/** The OpenAPI document of the running code; every operation documents its errors */
export function buildOpenApiDocument(app: INestApplication, serverUrl: string): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Kuybi API')
    .setDescription('Kuybi admin and public web API')
    .setVersion('1.0.0')
    .addServer(serverUrl)
    .addBearerAuth()
    .build()

  // Every operation documents its errors as RFC 9457 problems
  return addProblemResponses(SwaggerModule.createDocument(app, config))
}

/** A copy for publication, without the endpoints API clients cannot or should not call */
export function toPublicDocument(document: OpenAPIObject): OpenAPIObject {
  const isPublic = (path: string) =>
    !NON_PUBLIC_PATHS.some(prefix => path === prefix || path.startsWith(`${prefix}/`))

  return {
    ...document,
    paths: Object.fromEntries(Object.entries(document.paths).filter(([path]) => isPublic(path)))
  }
}
