import { INestApplication, NestInterceptor, Type, ValidationPipe } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { validationExceptionFactory } from '@shared/errors'
import { HttpExceptionFilter } from '@shared/filters/http-exception.filter'
import { RequestIdInterceptor } from '@shared/interceptors/request-id.interceptor'
import { TransformInterceptor } from '@shared/interceptors/transform.interceptor'
import { RAW_PATHS } from '@shared/utils/raw-paths'
import { TrustProxySetting } from '@shared/utils/request.util'
import compression from 'compression'
import helmet from 'helmet'
import { Logger } from 'nestjs-pino'

import { RequestIdMiddleware } from '@core/http/middleware/request-id.middleware'
import { LoggingContextInterceptor } from '@core/logging/logging-context.interceptor'
import { LoggingContextService } from '@core/logging/logging-context.service'
import { httpMetricsMiddleware } from '@core/observability/http-metrics'
import { SentryInterceptor, SentryService, serverErrorReporter } from '@core/sentry'

interface HttpConfig {
  corsOrigin: string
  trustProxy: TrustProxySetting
}

interface CompressionConfig {
  enabled: boolean
  threshold: number
  level: number
}

/**
 * The HTTP pipeline shared by the API (main.ts) and the integration tests: security
 * headers, CORS, the /api prefix, compression, validation, the global exception filter
 * and the global interceptors. Tests that build their own pipeline test a different API.
 *
 * Providers a test module may leave out (LoggingContextService, SentryService) are
 * optional; ConfigService and the nestjs-pino Logger are required.
 */
export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService)
  const logger = app.get(Logger)
  const optional = <T>(token: Type<T>): T | undefined => {
    try {
      return app.get(token, { strict: false })
    } catch {
      return undefined
    }
  }

  // req.ip (rate limiting, sessions, audit) comes from X-Forwarded-For only through
  // these proxies; without it every client behind a load balancer shares one IP
  const httpConfig = configService.get<HttpConfig>('http')
  app
    .getHttpAdapter()
    .getInstance()
    .set('trust proxy', httpConfig?.trustProxy ?? false)

  // First, before the request logger: every log line, audit entry and error response
  // of the request carries the same id
  const requestIds = new RequestIdMiddleware()
  app.use(requestIds.use.bind(requestIds))
  // Request counts by route, status and error code, and durations (/metrics)
  app.use(httpMetricsMiddleware())

  app.use(helmet())

  const corsOrigin = httpConfig?.corsOrigin ?? '*'
  app.enableCors({
    origin: corsOrigin.includes(',') ? corsOrigin.split(',').map(o => o.trim()) : corsOrigin,
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: 'Content-Type, Accept, Authorization, Idempotency-Key'
  })

  // Admin API: /api/v1/*, public web API: /api/web/v1/* (versions live in the controller
  // paths). /metrics and the public keys stay unprefixed.
  app.setGlobalPrefix('api', { exclude: RAW_PATHS })

  const compressionConfig = configService.get<CompressionConfig>('compression', {
    enabled: true,
    threshold: 1024,
    level: 6
  })
  if (compressionConfig.enabled) {
    app.use(
      compression({
        filter: (req, res) => {
          if (req.headers['x-no-compression']) {
            return false
          }
          if (res.getHeader('Content-Type')?.toString().includes('application/json')) {
            return true
          }
          return compression.filter(req, res)
        },
        threshold: compressionConfig.threshold,
        level: compressionConfig.level
      })
    )
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      // One FieldError per failed constraint (problem `errors`), not a list of sentences
      exceptionFactory: validationExceptionFactory,
      // The factory needs the class of the validated object to look up `params`, and Nest
      // leaves the object out by default. The factory never sends it.
      validationError: { target: true }
    })
  )

  const sentry = optional(SentryService)
  const sentryEnabled = sentry?.isEnabled() ?? false

  // The only global filter, so every error has the same shape. It reports 5xx to Sentry.
  app.useGlobalFilters(
    new HttpExceptionFilter(
      logger,
      configService,
      sentry && sentryEnabled ? serverErrorReporter(sentry) : undefined
    )
  )

  const interceptors: NestInterceptor[] = [new RequestIdInterceptor()]
  if (sentry && sentryEnabled) {
    interceptors.push(new SentryInterceptor(sentry))
  }
  const loggingContext = optional(LoggingContextService)
  if (loggingContext) {
    interceptors.push(new LoggingContextInterceptor(loggingContext, configService))
  }
  interceptors.push(new TransformInterceptor())
  app.useGlobalInterceptors(...interceptors)
}
