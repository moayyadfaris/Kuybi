import { isLocalEnvironment } from '@shared/utils/environment'
import { parseTrustProxy } from '@shared/utils/request.util'
import { readFileSync } from 'fs'
import { join } from 'path'

import { DEFAULT_BCRYPT_ROUNDS } from '../security/password-hasher'

export const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) {
    return fallback
  }
  return ['true', '1', 'yes', 'on'].includes(value.toLowerCase())
}

export const parseNumber = (value: string | undefined, fallback: number): number => {
  const parsed = parseInt(value ?? '', 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

const parseList = (value: string | undefined, fallback: string[]): string[] => {
  if (!value) {
    return fallback
  }
  return value
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
}

/** The mail settings .env.example ships with */
const EXAMPLE_SMTP = {
  host: 'smtp.gmail.com',
  user: 'your-email@gmail.com',
  password: 'your-app-password'
}

/**
 * Someone set up mail: a server that is not the example's, or a login of their own for it.
 * The example login is fine for another host, because a mail catcher ignores it.
 */
function isSmtpConfigured({ SMTP_HOST, SMTP_USER, SMTP_PASSWORD } = process.env): boolean {
  // The default test inbox needs a login
  if (!SMTP_HOST) return !!SMTP_USER
  return (
    SMTP_HOST !== EXAMPLE_SMTP.host ||
    (SMTP_USER !== EXAMPLE_SMTP.user && SMTP_PASSWORD !== EXAMPLE_SMTP.password)
  )
}

/** The application's own version; it is started from its project folder */
function packageVersion(): string {
  try {
    return JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version
  } catch {
    return 'unknown'
  }
}

/** What differs between applications built on this base; the environment wins over all of it */
export interface AppDefaults {
  /** In logs and error reports */
  name: string
  /** Name on its database connections (pg_stat_activity), and default database */
  database: string
  port: number
  logDir: string
  /**
   * Keeps the application's cache keys, queues and rate limits apart on a shared Redis.
   * Kuybi has none, so that its key names stay as they always were.
   */
  namespace?: string
}

/** The settings every application has; an edition adds its own (src/config for Kuybi) */
export function baseConfiguration(defaults: AppDefaults) {
  const env = process.env.NODE_ENV || 'development'
  const logDir = process.env.LOG_DIR || defaults.logDir
  const namespace = process.env.APP_NAMESPACE || defaults.namespace

  return {
    app: {
      name: process.env.APP_NAME || defaults.name,
      env,
      // The public site emailed links point at (verify email, reset password, sign in);
      // required outside development and test
      publicUrl: (process.env.APP_PUBLIC_URL || `http://localhost:${defaults.port}`).replace(
        /\/+$/,
        ''
      )
    },
    http: {
      host: process.env.APP_HOST || '0.0.0.0',
      port: parseNumber(process.env.APP_PORT, defaults.port),
      corsOrigin: process.env.CORS_ORIGIN || '*',
      // Proxies whose X-Forwarded-For may set req.ip (none by default; see parseTrustProxy)
      trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
      // Opt-in outside development/test (SWAGGER_ENABLED=true)
      swaggerEnabled: parseBoolean(process.env.SWAGGER_ENABLED, isLocalEnvironment(env)),
      // Raw error messages and stack traces in responses: development/test only, no override
      exposeErrorDetails: isLocalEnvironment(env)
    },
    logging: {
      level: process.env.LOG_LEVEL || (env === 'production' ? 'info' : 'debug'),
      console: {
        enabled: parseBoolean(process.env.LOG_ENABLE_CONSOLE, env !== 'production'),
        pretty: parseBoolean(process.env.LOG_PRETTY_PRINT, env !== 'production')
      },
      directories: {
        active: logDir,
        archive: process.env.LOG_ARCHIVE_DIR || `${logDir}/archive`
      },
      rotation: {
        enabled: parseBoolean(process.env.LOG_ROTATION_ENABLED, true),
        maxBytes: parseNumber(process.env.LOG_ROTATE_MAX_BYTES, 10 * 1024 * 1024),
        checkIntervalMinutes: parseNumber(process.env.LOG_ROTATE_CHECK_INTERVAL, 15)
      },
      retentionDays: parseNumber(process.env.LOG_RETENTION_DAYS, 7),
      // A request taking longer is logged as a warning (0 turns it off)
      slowRequestMs: parseNumber(process.env.LOG_SLOW_REQUEST_MS, 1000),
      // Fields of a failed request's body shown in its log line (no personal data)
      payloadPreview: {
        allowedFields: parseList(process.env.LOG_SAFE_FIELDS, [
          'id',
          'title',
          'status',
          'type',
          'priority',
          'userId'
        ]),
        maxFieldLength: parseNumber(process.env.LOG_PAYLOAD_FIELD_LIMIT, 160)
      },
      shipper: {
        enabled: parseBoolean(process.env.LOG_SHIPPER_ENABLED, false),
        endpoint: process.env.LOG_SHIPPER_ENDPOINT,
        apiKey: process.env.LOG_SHIPPER_API_KEY,
        flushOnRotateOnly: parseBoolean(process.env.LOG_SHIPPER_FLUSH_ON_ROTATE, true)
      }
    },
    database: {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USERNAME || 'postgres',
      password: process.env.DB_PASSWORD || 'postgres',
      name: process.env.DB_NAME || defaults.database,
      logging: process.env.TYPEORM_LOGGING === 'true',
      // TLS to Postgres; a deployed environment with a remote host must set DB_SSL
      ssl: {
        enabled: parseBoolean(process.env.DB_SSL, false),
        rejectUnauthorized: parseBoolean(process.env.DB_SSL_REJECT_UNAUTHORIZED, true),
        caFile: process.env.DB_SSL_CA_FILE || undefined
      },
      // Session limits (see postgresOptions); 0 disables one
      statementTimeoutMs: parseNumber(process.env.DB_STATEMENT_TIMEOUT_MS, 60000),
      idleInTransactionTimeoutMs: parseNumber(process.env.DB_IDLE_IN_TRANSACTION_TIMEOUT_MS, 60000),
      migrationLockTimeoutMs: parseNumber(process.env.DB_MIGRATION_LOCK_TIMEOUT_MS, 10000),
      pool: {
        enabled: parseBoolean(process.env.DB_POOL_ENABLED, env === 'production'),
        min: parseNumber(process.env.DB_POOL_MIN, env === 'production' ? 2 : 1),
        max: parseNumber(process.env.DB_POOL_MAX, env === 'production' ? 10 : 5),
        acquireTimeoutMillis: parseNumber(process.env.DB_POOL_ACQUIRE_TIMEOUT, 30000),
        idleTimeoutMillis: parseNumber(process.env.DB_POOL_IDLE_TIMEOUT, 30000)
      }
    },
    // HTTP response compression (app.setup)
    compression: {
      enabled: parseBoolean(process.env.COMPRESSION_ENABLED, true),
      threshold: parseNumber(process.env.COMPRESSION_THRESHOLD, 1024),
      level: parseNumber(process.env.COMPRESSION_LEVEL, 6)
    },
    security: {
      bcryptRounds: parseNumber(process.env.BCRYPT_ROUNDS, DEFAULT_BCRYPT_ROUNDS)
    },
    metrics: {
      // Needed to read /metrics; empty: no token needed
      token: process.env.METRICS_TOKEN || ''
    },
    rateLimit: {
      ttl: parseInt(process.env.THROTTLE_TTL || '60', 10),
      limit: parseInt(process.env.THROTTLE_LIMIT || '20', 10)
    },
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD || undefined,
      db: parseInt(process.env.REDIS_DB || '0', 10),
      queueDb: parseInt(process.env.REDIS_QUEUE_DB || '1', 10), // Separate DB for queues
      ttl: parseInt(process.env.REDIS_TTL || '3600', 10), // 1 hour default
      // Prefix of every cache key (entries and tag sets); the Redis server may be shared
      cacheNamespace: process.env.CACHE_NAMESPACE || namespace || 'kuybi',
      // Prefix of every BullMQ key ('bull' is its own default)
      queuePrefix: namespace ? `bull-${namespace}` : 'bull',
      rateLimitNamespace: namespace || 'kuybi'
    },
    email: {
      from: process.env.EMAIL_FROM || 'noreply@kuybi.dev',
      supportEmail: process.env.EMAIL_SUPPORT || 'support@kuybi.dev',
      securityEmail: process.env.EMAIL_SECURITY || 'security@kuybi.dev',
      smtp: {
        // False: the mail server is never contacted, and sending fails with the reason
        configured: isSmtpConfigured(),
        host: process.env.SMTP_HOST || 'smtp.ethereal.email',
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: parseBoolean(process.env.SMTP_SECURE, false),
        user: process.env.SMTP_USER || '',
        password: process.env.SMTP_PASSWORD || '',
        // Plain ports must upgrade with STARTTLS; certificates are verified. Both can be
        // turned off for local mail catchers only (refused outside development/test)
        requireTls: parseBoolean(process.env.SMTP_REQUIRE_TLS, true),
        tlsRejectUnauthorized: parseBoolean(process.env.SMTP_TLS_REJECT_UNAUTHORIZED, true)
      }
    },
    resilience: {
      smtp: {
        timeoutMs: parseNumber(process.env.SMTP_TIMEOUT_MS, 15000),
        failureThreshold: parseNumber(process.env.SMTP_CIRCUIT_BREAKER_FAILURES, 5),
        resetTimeoutMs: parseNumber(process.env.SMTP_CIRCUIT_BREAKER_RESET_MS, 30000)
      },
      cache: {
        timeoutMs: parseNumber(process.env.CACHE_TIMEOUT_MS, 1500),
        failureThreshold: parseNumber(process.env.CACHE_CIRCUIT_BREAKER_FAILURES, 10),
        resetTimeoutMs: parseNumber(process.env.CACHE_CIRCUIT_BREAKER_RESET_MS, 20000)
      }
    },
    sentry: {
      enabled: parseBoolean(process.env.SENTRY_ENABLED, env === 'production'),
      dsn: process.env.SENTRY_DSN || '',
      environment: process.env.SENTRY_ENVIRONMENT || env,
      release: process.env.SENTRY_RELEASE || `${defaults.name}@${packageVersion()}`,
      tracesSampleRate:
        parseNumber(process.env.SENTRY_TRACES_SAMPLE_RATE, env === 'production' ? 10 : 0) / 100,
      profilesSampleRate:
        parseNumber(process.env.SENTRY_PROFILES_SAMPLE_RATE, env === 'production' ? 10 : 0) / 100,
      debug: parseBoolean(process.env.SENTRY_DEBUG, false)
    },
    observability: {
      tracing: {
        enabled: parseBoolean(process.env.OBSERVABILITY_TRACING_ENABLED, true),
        jaegerHost: process.env.OBSERVABILITY_JAEGER_HOST || 'localhost',
        jaegerPort: parseInt(process.env.OBSERVABILITY_JAEGER_PORT || '4318', 10)
      }
    }
  }
}
