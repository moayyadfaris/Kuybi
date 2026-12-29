// The import order matters here: tracing must start before the imports below load the
// libraries it instruments (express, ioredis, the Redis client), so it is not sorted
/* eslint-disable simple-import-sort/imports */
import './tracing'

import { runApi } from '@core/app/run-api'

import { AppModule } from './app.module'
import { buildOpenApiDocument } from './openapi/build-openapi'

void runApi(AppModule, buildOpenApiDocument)
