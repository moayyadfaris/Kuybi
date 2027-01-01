import { baseConfiguration, parseBoolean, parseNumber } from '@core/config/configuration'

/** Days in a duration such as "30d", "12h" or "90m" (the JWT_REFRESH_EXPIRES_IN format) */
const UNIT_DAYS: Record<string, number> = { d: 1, h: 1 / 24, m: 1 / 1440 }
export const parseDurationDays = (value: string): number => {
  const match = /^(\d+)([dhm])$/.exec(value)
  if (!match) throw new Error(`Invalid duration "${value}" (expected e.g. 30d, 12h, 90m)`)
  return Number(match[1]) * UNIT_DAYS[match[2]]
}

/** The keys .env.example ships with */
const EXAMPLE_S3_KEYS = ['your-access-key-id', 'your-secret-access-key']

/** Kuybi's settings: the base's, and those of its own features */
export default () => {
  const base = baseConfiguration({
    name: 'kuybi-nest',
    database: 'kuybi',
    port: 4040,
    logDir: './logs'
  })
  const defaultBucket = process.env.S3_BUCKET || 'kuybi-dev-attachments'
  const accessKeyId =
    process.env.S3_ACCESS || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID
  const secretAccessKey =
    process.env.S3_SECRET || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY

  return {
    ...base,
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
      // Refuse sign-in until the emailed link was opened
      requireVerifiedEmail: parseBoolean(process.env.REQUIRE_VERIFIED_EMAIL, false),
      passwordChangeCooldownHours: parseNumber(process.env.PASSWORD_CHANGE_COOLDOWN_HOURS, 1),
      enableBreachDetection: parseBoolean(process.env.ENABLE_BREACH_DETECTION, true),
      // Sessions one user may hold; a new sign-in ends the oldest beyond it
      maxConcurrentSessions: parseNumber(process.env.SESSION_MAX_PER_USER, 5)
    },
    security: {
      ...base.security,
      accountLockout: {
        enabled: parseBoolean(process.env.ACCOUNT_LOCKOUT_ENABLED, true),
        maxAttempts: parseNumber(process.env.ACCOUNT_LOCKOUT_MAX_ATTEMPTS, 5),
        lockDuration: parseNumber(process.env.ACCOUNT_LOCKOUT_DURATION, 30 * 60 * 1000), // 30 minutes
        resetAttemptsPeriod: parseNumber(process.env.ACCOUNT_LOCKOUT_RESET_PERIOD, 15 * 60 * 1000), // 15 minutes
        notifyOnLockout: parseBoolean(process.env.ACCOUNT_LOCKOUT_NOTIFY_LOCK, true),
        notifyOnUnlock: parseBoolean(process.env.ACCOUNT_LOCKOUT_NOTIFY_UNLOCK, true)
      }
    },
    s3: {
      // Someone set it up: a bucket, and not the example's keys. No keys at all is fine: the
      // AWS default chain provides them. False: uploads fail and /health does not check S3
      configured:
        !!process.env.S3_BUCKET &&
        ![accessKeyId, secretAccessKey].some(key => key && EXAMPLE_S3_KEYS.includes(key)),
      bucket: defaultBucket,
      region: process.env.S3_REGION || 'us-east-1',
      baseUrl: process.env.S3_BASE_URL || `https://${defaultBucket}.s3.amazonaws.com`,
      uploadPrefix: process.env.S3_UPLOAD_PREFIX || 'uploads',
      accessKeyId,
      secretAccessKey,
      // Temporary credentials only; without static keys the AWS default chain is used
      sessionToken: process.env.S3_SESSION_TOKEN || process.env.AWS_SESSION_TOKEN
    },
    audit: {
      enabled: parseBoolean(process.env.AUDIT_ENABLED, true),
      // Days rows are kept (the daily purge deletes older ones); 0 keeps them forever
      retentionDays: parseNumber(process.env.AUDIT_RETENTION_DAYS, 180),
      // Days critical rows are kept; never less than retentionDays
      criticalRetentionDays: parseNumber(process.env.AUDIT_CRITICAL_RETENTION_DAYS, 365)
    },
    resilience: {
      ...base.resilience,
      s3: {
        timeoutMs: parseNumber(process.env.S3_TIMEOUT_MS, 10000),
        failureThreshold: parseNumber(process.env.S3_CIRCUIT_BREAKER_FAILURES, 5),
        resetTimeoutMs: parseNumber(process.env.S3_CIRCUIT_BREAKER_RESET_MS, 30000)
      }
    },
    bullBoard: {
      username: process.env.BULL_BOARD_USERNAME || 'admin',
      password: process.env.BULL_BOARD_PASSWORD,
      port: parseInt(process.env.BULL_BOARD_PORT || '4050', 10)
    }
  }
}
