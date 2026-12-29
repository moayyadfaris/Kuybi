import { isLocalEnvironment } from '@shared/utils/environment'
import { parseTrustProxy } from '@shared/utils/request.util'

import { DEFAULT_BCRYPT_ROUNDS } from '../security/password-hasher'

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) {
    return fallback
  }
  return ['true', '1', 'yes', 'on'].includes(value.toLowerCase())
}

const parseNumber = (value: string | undefined, fallback: number): number => {
  const parsed = parseInt(value ?? '', 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

/** Days in a duration such as "30d", "12h" or "90m" (the JWT_REFRESH_EXPIRES_IN format) */
const UNIT_DAYS: Record<string, number> = { d: 1, h: 1 / 24, m: 1 / 1440 }
export const parseDurationDays = (value: string): number => {
  const match = /^(\d+)([dhm])$/.exec(value)
  if (!match) throw new Error(`Invalid duration "${value}" (expected e.g. 30d, 12h, 90m)`)
  return Number(match[1]) * UNIT_DAYS[match[2]]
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

export default () => {
  const defaultBucket = process.env.S3_BUCKET || 'kuybi-dev-attachments'
  const env = process.env.NODE_ENV || 'development'
  const logDir = process.env.LOG_DIR || './logs'

  return {
    app: {
      name: process.env.APP_NAME || 'kuybi-nest',
      env,
      // The public site emailed links point at (verify email, reset password, sign in);
      // required outside development and test
      publicUrl: (process.env.APP_PUBLIC_URL || 'http://localhost:4040').replace(/\/+$/, '')
    },
    http: {
      host: process.env.APP_HOST || '0.0.0.0',
      port: parseInt(process.env.APP_PORT || '4040', 10),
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
      name: process.env.DB_NAME || 'kuybi',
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
    attachments: {
      // Multipart image uploads are processed in the worker unless a request says otherwise
      asyncProcessing: parseBoolean(process.env.ATTACHMENT_ASYNC_PROCESSING, false),
      // Bytes of multipart uploads one process holds in memory at once (UploadBudgetGuard)
      maxInFlightUploadBytes:
        parseNumber(process.env.ATTACHMENT_MAX_IN_FLIGHT_MB, 300) * 1024 * 1024
    },
    stories: {
      // Automatic versions kept per story and branch (the daily prune deletes older ones)
      keepAutoVersions: parseNumber(process.env.STORY_KEEP_AUTO_VERSIONS, 50)
    },
    auth: {
      jwtSecret: process.env.JWT_SECRET,
      // Shared sign-in (docs/adr/0013); no file: tokens are signed with jwtSecret
      jwtKeysFile: process.env.JWT_KEYS_FILE || '',
      jwtActiveKey: process.env.JWT_ACTIVE_KEY || '',
      jwtIssuer: process.env.JWT_ISSUER || 'kuybi',
      jwtAudience: process.env.JWT_AUDIENCE || 'kuybi',
      jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '10m',
      // Lifetime of a session and its refresh token (JWT_REFRESH_EXPIRES_IN, e.g. 30d)
      sessionDays: parseDurationDays(process.env.JWT_REFRESH_EXPIRES_IN || '7d'),
      passwordChangeCooldownHours: parseNumber(process.env.PASSWORD_CHANGE_COOLDOWN_HOURS, 1),
      enableBreachDetection: parseBoolean(process.env.ENABLE_BREACH_DETECTION, true),
      // Sessions one user may hold; a new sign-in ends the oldest beyond it
      maxConcurrentSessions: parseNumber(process.env.SESSION_MAX_PER_USER, 5)
    },
    // HTTP response compression (app.setup)
    compression: {
      enabled: parseBoolean(process.env.COMPRESSION_ENABLED, true),
      threshold: parseNumber(process.env.COMPRESSION_THRESHOLD, 1024),
      level: parseNumber(process.env.COMPRESSION_LEVEL, 6)
    },
    security: {
      bcryptRounds: parseNumber(process.env.BCRYPT_ROUNDS, DEFAULT_BCRYPT_ROUNDS),
      accountLockout: {
        enabled: parseBoolean(process.env.ACCOUNT_LOCKOUT_ENABLED, true),
        maxAttempts: parseNumber(process.env.ACCOUNT_LOCKOUT_MAX_ATTEMPTS, 5),
        lockDuration: parseNumber(process.env.ACCOUNT_LOCKOUT_DURATION, 30 * 60 * 1000), // 30 minutes
        resetAttemptsPeriod: parseNumber(process.env.ACCOUNT_LOCKOUT_RESET_PERIOD, 15 * 60 * 1000), // 15 minutes
        notifyOnLockout: parseBoolean(process.env.ACCOUNT_LOCKOUT_NOTIFY_LOCK, true),
        notifyOnUnlock: parseBoolean(process.env.ACCOUNT_LOCKOUT_NOTIFY_UNLOCK, true)
      }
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
      cacheNamespace: process.env.CACHE_NAMESPACE || 'kuybi'
    },
    s3: {
      bucket: defaultBucket,
      region: process.env.S3_REGION || 'us-east-1',
      baseUrl: process.env.S3_BASE_URL || `https://${defaultBucket}.s3.amazonaws.com`,
      uploadPrefix: process.env.S3_UPLOAD_PREFIX || 'uploads',
      accessKeyId:
        process.env.S3_ACCESS || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey:
        process.env.S3_SECRET ||
        process.env.S3_SECRET_ACCESS_KEY ||
        process.env.AWS_SECRET_ACCESS_KEY,
      // Temporary credentials only; without static keys the AWS default chain is used
      sessionToken: process.env.S3_SESSION_TOKEN || process.env.AWS_SESSION_TOKEN
    },
    email: {
      from: process.env.EMAIL_FROM || 'noreply@kuybi.dev',
      supportEmail: process.env.EMAIL_SUPPORT || 'support@kuybi.dev',
      securityEmail: process.env.EMAIL_SECURITY || 'security@kuybi.dev',
      smtp: {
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
    audit: {
      enabled: parseBoolean(process.env.AUDIT_ENABLED, true),
      // Days rows are kept (the daily purge deletes older ones); 0 keeps them forever
      retentionDays: parseNumber(process.env.AUDIT_RETENTION_DAYS, 180),
      // Days critical rows are kept; never less than retentionDays
      criticalRetentionDays: parseNumber(process.env.AUDIT_CRITICAL_RETENTION_DAYS, 365)
    },
    resilience: {
      s3: {
        timeoutMs: parseNumber(process.env.S3_TIMEOUT_MS, 10000),
        failureThreshold: parseNumber(process.env.S3_CIRCUIT_BREAKER_FAILURES, 5),
        resetTimeoutMs: parseNumber(process.env.S3_CIRCUIT_BREAKER_RESET_MS, 30000)
      },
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
      release: process.env.SENTRY_RELEASE || 'kuybi-nest@0.1.0',
      tracesSampleRate:
        parseNumber(process.env.SENTRY_TRACES_SAMPLE_RATE, env === 'production' ? 10 : 0) / 100,
      profilesSampleRate:
        parseNumber(process.env.SENTRY_PROFILES_SAMPLE_RATE, env === 'production' ? 10 : 0) / 100,
      debug: parseBoolean(process.env.SENTRY_DEBUG, false)
    },
    bullBoard: {
      username: process.env.BULL_BOARD_USERNAME || 'admin',
      password: process.env.BULL_BOARD_PASSWORD,
      port: parseInt(process.env.BULL_BOARD_PORT || '4050', 10)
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
