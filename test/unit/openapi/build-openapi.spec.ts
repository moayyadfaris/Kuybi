import type { OpenAPIObject } from '@nestjs/swagger'
import { toPublicDocument } from '@app/openapi/build-openapi'

describe('toPublicDocument', () => {
  it('drops development-only and metrics paths, keeps the rest', () => {
    const op = { get: { responses: {} } }
    const document = {
      openapi: '3.0.0',
      info: { title: 't', version: '1' },
      paths: {
        '/metrics': op,
        '/api/v1/email-test/send': op,
        '/api/v1/email-queue-test/stats': op,
        '/api/sentry-test': op,
        '/api/v1/stories': op
      }
    } as unknown as OpenAPIObject

    expect(Object.keys(toPublicDocument(document).paths)).toEqual(['/api/v1/stories'])
    expect(Object.keys(document.paths)).toHaveLength(5)
  })
})
