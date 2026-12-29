// The import order matters here: tracing must start before the imports below load the
// libraries it instruments, so it is not sorted
/* eslint-disable simple-import-sort/imports */
import './tracing'

import { runApi } from '@core/app/run-api'
import { createOpenApiDocument } from '@core/http/openapi-document'

import { AppModule } from './app.module'

void runApi(AppModule, (app, serverUrl) =>
  createOpenApiDocument(app, serverUrl, {
    title: 'Kuybi Service API',
    description: 'A service that trusts the sign-in of Kuybi'
  })
)
