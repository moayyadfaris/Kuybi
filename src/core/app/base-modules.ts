import { DynamicModule, Logger, ModuleMetadata, Type } from '@nestjs/common'
import { ConfigFactory, ConfigModule, ConfigService } from '@nestjs/config'
import { ScheduleModule } from '@nestjs/schedule'
import { seconds, ThrottlerModule } from '@nestjs/throttler'
import { envFile } from '@shared/utils/environment'
import { LoggerModule } from 'nestjs-pino'

import { CacheConfigModule } from '@core/cache/cache.module'
import { createLoggerConfig } from '@core/config/logger.config'
import { EventsModule } from '@core/events'
import { LoggingModule } from '@core/logging/logging.module'
import { ObservabilityModule } from '@core/observability/observability.module'
import { OutboxRelayModule } from '@core/outbox'
import { QueuesModule } from '@core/queues/queues.module'
import { SentryModule } from '@core/sentry'
import { ShutdownModule } from '@core/shutdown/shutdown.module'
import { RedisThrottlerStorage } from '@core/throttling/redis-throttler.storage'

export interface ApplicationParts {
  configuration: ConfigFactory
  /** Checks the environment; throws to refuse the start */
  validate: (config: Record<string, unknown>) => object
  /** TypeORM with the application's entities */
  database: Type<unknown> | DynamicModule
}

type Imports = NonNullable<ModuleMetadata['imports']>

const settingsAndLogs = ({ configuration, validate }: ApplicationParts): Imports => [
  ConfigModule.forRoot({
    isGlobal: true,
    load: [configuration],
    // A class instance, which the types do not count as a record
    validate: validate as (config: Record<string, unknown>) => Record<string, unknown>,
    envFilePath: envFile()
  }),
  // Pino structured logging with request correlation
  LoggerModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (configService: ConfigService) => createLoggerConfig(configService)
  })
]

/**
 * The imports of an API's root module: the base around the application's features. Rate
 * limits apply once the module also provides ThrottlerGuard as APP_GUARD.
 */
export const apiModules = (parts: ApplicationParts, features: Imports): Imports => [
  ...settingsAndLogs(parts),
  ScheduleModule.forRoot(),
  ThrottlerModule.forRootAsync({
    inject: [ConfigService],
    useFactory: (configService: ConfigService) => {
      const ttl = configService.get<number>('rateLimit.ttl', 60)
      const limit = configService.get<number>('rateLimit.limit', 20)
      const logger = new Logger('RateLimit')
      let lastWarning = 0
      return {
        // Shared by all API instances; per-process fallback if Redis is unreachable
        storage: new RedisThrottlerStorage(
          {
            host: configService.get<string>('redis.host'),
            port: configService.get<number>('redis.port'),
            password: configService.get<string>('redis.password') || undefined,
            db: configService.get<number>('redis.db', 0)
          },
          error => {
            if (Date.now() - lastWarning < 60_000) return
            lastWarning = Date.now()
            logger.warn(`Rate-limit storage unavailable, counting per process: ${String(error)}`)
          },
          configService.get<string>('redis.rateLimitNamespace')
        ),
        throttlers: [
          {
            name: 'default',
            // THROTTLE_TTL is in seconds; @nestjs/throttler v5+ expects milliseconds
            ttl: seconds(ttl),
            limit
          }
        ]
      }
    }
  }),
  parts.database,
  CacheConfigModule,
  SentryModule.forRoot(),
  QueuesModule,
  ...features,
  LoggingModule,
  EventsModule,
  ObservabilityModule,
  ShutdownModule
]

/** The imports of a worker's root module; `features` contribute processors and schedulers */
export const workerModules = (parts: ApplicationParts, features: Imports): Imports => [
  ...settingsAndLogs(parts),
  QueuesModule,
  parts.database,
  CacheConfigModule,
  LoggingModule,
  SentryModule.forRoot(),
  OutboxRelayModule,
  EventsModule,
  ShutdownModule,
  ...features
]
