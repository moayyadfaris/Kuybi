import { INestApplication } from '@nestjs/common'
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger'

import { addProblemResponses } from './openapi-problems'

/** The OpenAPI document of the running code; every operation documents its errors */
export function createOpenApiDocument(
  app: INestApplication,
  serverUrl: string,
  about: { title: string; description: string }
): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(about.title)
    .setDescription(about.description)
    .setVersion('1.0.0')
    .addServer(serverUrl)
    .addBearerAuth()
    .build()

  // Every operation documents its errors as RFC 9457 problems
  return addProblemResponses(SwaggerModule.createDocument(app, config))
}
