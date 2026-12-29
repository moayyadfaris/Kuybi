import { INestApplication } from '@nestjs/common'
import type { OpenAPIObject } from '@nestjs/swagger'

import { createOpenApiDocument } from '@core/http/openapi-document'

/** Endpoints that exist for development or for Prometheus, not for API clients */
const NON_PUBLIC_PATHS = [
  '/metrics',
  '/api/v1/email-test',
  '/api/v1/email-queue-test',
  '/api/sentry-test'
]

/** The OpenAPI document of the running code */
export const buildOpenApiDocument = (app: INestApplication, serverUrl: string): OpenAPIObject =>
  createOpenApiDocument(app, serverUrl, {
    title: 'Kuybi API',
    description: 'Kuybi admin and public web API'
  })

/** A copy for publication, without the endpoints API clients cannot or should not call */
export function toPublicDocument(document: OpenAPIObject): OpenAPIObject {
  const isPublic = (path: string) =>
    !NON_PUBLIC_PATHS.some(prefix => path === prefix || path.startsWith(`${prefix}/`))

  return {
    ...document,
    paths: Object.fromEntries(Object.entries(document.paths).filter(([path]) => isPublic(path)))
  }
}
