import { ENVIRONMENTS, isLocalEnvironment } from '@shared/utils/environment'
import { plainToInstance, Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, validateSync } from 'class-validator'

// @Type reads decorator metadata: load the polyfill even when this module is imported first
import 'reflect-metadata'

/** A switch as configuration.ts parses it (parseBoolean): anything else would read as false */
export const IsBooleanText = () =>
  Matches(/^(true|false|1|0|yes|no|on|off)$/i, { message: '$property must be true or false' })

/** The variables every application reads; an edition extends it with its own */
export class BaseEnvironment {
  // A typo such as "prod" must not boot with the development defaults
  @IsIn(ENVIRONMENTS)
  @IsOptional()
  NODE_ENV?: string

  // Keeps cache keys, queues and rate limits apart from other applications on the same
  // Redis. Changing it leaves already queued jobs behind.
  @Matches(/^[A-Za-z0-9._-]+$/)
  @IsOptional()
  APP_NAMESPACE?: string

  @IsString()
  @IsOptional()
  APP_NAME?: string

  @IsString()
  @IsOptional()
  APP_HOST?: string

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  APP_PORT?: number

  @IsString()
  CORS_ORIGIN?: string

  @IsString()
  @IsOptional()
  TRUST_PROXY?: string

  @IsString()
  @IsOptional()
  DB_HOST?: string

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  DB_PORT?: number

  @IsString()
  @IsOptional()
  DB_USERNAME?: string

  @IsString()
  @IsOptional()
  DB_PASSWORD?: string

  @IsString()
  @IsOptional()
  DB_NAME?: string

  @IsIn(['true', 'false'])
  @IsOptional()
  COMPRESSION_ENABLED?: string

  // Smallest response (bytes) worth compressing
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  COMPRESSION_THRESHOLD?: number

  // zlib level: 0 none, 1 fastest .. 9 smallest
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(9)
  @IsOptional()
  COMPRESSION_LEVEL?: number

  @IsString()
  @IsOptional()
  EMAIL_SECURITY?: string

  // bcrypt cost; 4 is only for fast tests (see assertProductionSecrets)
  @Type(() => Number)
  @IsInt()
  @Min(4)
  @Max(15)
  @IsOptional()
  BCRYPT_ROUNDS?: number

  // Empty turns it off. Spaces would never match what a client sends.
  @Matches(/^(\S{16,})?$/, {
    message: '$property must be empty, or at least 16 characters without spaces'
  })
  @IsOptional()
  METRICS_TOKEN?: string

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  THROTTLE_TTL?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  THROTTLE_LIMIT?: number

  @IsString()
  @IsOptional()
  LOG_LEVEL?: string

  @IsString()
  @IsOptional()
  LOG_DIR?: string

  @IsString()
  @IsOptional()
  LOG_ARCHIVE_DIR?: string

  @IsString()
  @IsOptional()
  LOG_ENABLE_CONSOLE?: string

  @IsString()
  @IsOptional()
  LOG_PRETTY_PRINT?: string

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  LOG_ROTATE_MAX_BYTES?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  LOG_ROTATE_CHECK_INTERVAL?: number

  // Requests slower than this (ms) are logged as warnings; 0 turns it off
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  LOG_SLOW_REQUEST_MS?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  LOG_RETENTION_DAYS?: number

  @IsString()
  @IsOptional()
  LOG_SAFE_FIELDS?: string

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  LOG_PAYLOAD_FIELD_LIMIT?: number

  @IsString()
  @IsOptional()
  LOG_SHIPPER_ENABLED?: string

  @IsString()
  @IsOptional()
  LOG_SHIPPER_ENDPOINT?: string

  @IsString()
  @IsOptional()
  LOG_SHIPPER_API_KEY?: string

  @IsString()
  @IsOptional()
  EMAIL_FROM?: string

  @IsString()
  @IsOptional()
  EMAIL_SUPPORT?: string

  @IsString()
  @IsOptional()
  SMTP_HOST?: string

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  SMTP_PORT?: number

  @IsString()
  @IsOptional()
  SMTP_SECURE?: string

  @IsString()
  @IsOptional()
  SMTP_USER?: string

  @IsString()
  @IsOptional()
  SMTP_PASSWORD?: string

  // TLS to Postgres: required to be set (true/false) for a remote host outside development/test
  @IsString()
  @IsOptional()
  DB_SSL?: string

  // "false" is refused outside development/test; supply DB_SSL_CA_FILE for a private CA
  @IsString()
  @IsOptional()
  DB_SSL_REJECT_UNAUTHORIZED?: string

  @IsString()
  @IsOptional()
  DB_SSL_CA_FILE?: string

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  DB_STATEMENT_TIMEOUT_MS?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  DB_IDLE_IN_TRANSACTION_TIMEOUT_MS?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  DB_MIGRATION_LOCK_TIMEOUT_MS?: number

  // "false" only for a local mail catcher without TLS; refused outside development/test
  @IsString()
  @IsOptional()
  SMTP_REQUIRE_TLS?: string

  // "false" only for a local mail catcher with a self-signed certificate; refused outside
  // development/test
  @IsString()
  @IsOptional()
  SMTP_TLS_REJECT_UNAUTHORIZED?: string

  // Public site for emailed links; required (http/https) outside development and test
  @IsString()
  @IsOptional()
  APP_PUBLIC_URL?: string

  // Prefix of every cache key; letters, digits, dot, dash and underscore
  @Matches(/^[A-Za-z0-9._-]+$/)
  @IsOptional()
  CACHE_NAMESPACE?: string

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  SMTP_TIMEOUT_MS?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  SMTP_CIRCUIT_BREAKER_FAILURES?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  SMTP_CIRCUIT_BREAKER_RESET_MS?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  CACHE_TIMEOUT_MS?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  CACHE_CIRCUIT_BREAKER_FAILURES?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  CACHE_CIRCUIT_BREAKER_RESET_MS?: number

  @IsString()
  @IsOptional()
  OBSERVABILITY_TRACING_ENABLED?: string

  @IsString()
  @IsOptional()
  OBSERVABILITY_JAEGER_HOST?: string

  @IsString()
  @IsOptional()
  OBSERVABILITY_JAEGER_PORT?: string

  // Numbers and switches read by configuration.ts: a typo fails at startup instead of
  // becoming NaN or a silent "false"
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  REDIS_PORT?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(15)
  @IsOptional()
  REDIS_DB?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(15)
  @IsOptional()
  REDIS_QUEUE_DB?: number

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  REDIS_TTL?: number

  @IsBooleanText()
  @IsOptional()
  DB_POOL_ENABLED?: string

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  DB_POOL_MIN?: number

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  DB_POOL_MAX?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  DB_POOL_IDLE_TIMEOUT?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  DB_POOL_ACQUIRE_TIMEOUT?: number

  @IsBooleanText()
  @IsOptional()
  TYPEORM_LOGGING?: string

  @IsBooleanText()
  @IsOptional()
  SWAGGER_ENABLED?: string

  @IsBooleanText()
  @IsOptional()
  LOG_ROTATION_ENABLED?: string

  @IsBooleanText()
  @IsOptional()
  LOG_SHIPPER_FLUSH_ON_ROTATE?: string

  @IsBooleanText()
  @IsOptional()
  SENTRY_ENABLED?: string

  @IsBooleanText()
  @IsOptional()
  SENTRY_DEBUG?: string

  // Percent of requests traced / profiled
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  SENTRY_TRACES_SAMPLE_RATE?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  SENTRY_PROFILES_SAMPLE_RATE?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  WORKER_SHUTDOWN_TIMEOUT_MS?: number
}

export function validateEnvironment<T extends object>(
  schema: new () => T,
  config: Record<string, unknown>
): T {
  const validatedConfig = plainToInstance(schema, config, { enableImplicitConversion: true })
  const errors = validateSync(validatedConfig, { skipMissingProperties: false })

  if (errors.length > 0) {
    throw new Error(errors.toString())
  }
  return validatedConfig
}

const MIN_SECRET_LENGTH = 32
const MIN_DEPLOYED_BCRYPT_ROUNDS = 10
const PLACEHOLDER_PATTERN = /change-me|changeme|admin123|^secret$|^password$/i

/**
 * Fails fast on settings that are only acceptable locally, such as missing secrets.
 * Applies to every environment except development and test (staging included), so a
 * deployed instance can never boot with the local defaults.
 */
export function refuseInDeployment(
  config: Record<string, unknown>,
  findProblems: (env: string) => string[]
): void {
  const env = typeof config.NODE_ENV === 'string' ? config.NODE_ENV : 'development'
  if (isLocalEnvironment(env)) {
    return
  }
  const problems = findProblems(env)
  if (problems.length > 0) {
    throw new Error(`Insecure ${env} configuration:\n  - ${problems.join('\n  - ')}`)
  }
}

/** Secrets that are missing or left at placeholder values */
export function secretProblems(
  config: Record<string, unknown>,
  required: string[],
  env: string
): string[] {
  return required.flatMap(key => {
    const value = config[key]
    if (typeof value !== 'string' || value.length === 0) {
      return [`${key} is required in ${env}`]
    }
    if (PLACEHOLDER_PATTERN.test(value)) {
      return [`${key} uses a placeholder value`]
    }
    if (key === 'JWT_SECRET' && value.length < MIN_SECRET_LENGTH) {
      return [`${key} must be at least ${MIN_SECRET_LENGTH} characters`]
    }
    return []
  })
}

/** What no deployed application may leave open: CORS, database TLS, certificate checks */
export function baseProblems(config: Record<string, unknown>, env: string): string[] {
  const problems: string[] = []

  // Environment values are strings; validateEnvironment converts only its own copy
  const rounds = Number(config.BCRYPT_ROUNDS)
  if (config.BCRYPT_ROUNDS !== undefined && rounds < MIN_DEPLOYED_BCRYPT_ROUNDS) {
    problems.push(`BCRYPT_ROUNDS must be at least ${MIN_DEPLOYED_BCRYPT_ROUNDS} in ${env}`)
  }

  const corsOrigin = config.CORS_ORIGIN
  if (typeof corsOrigin !== 'string' || corsOrigin.split(',').some(o => o.trim() === '*')) {
    problems.push(`CORS_ORIGIN must list the allowed origins in ${env} (no "*")`)
  }

  // Database credentials and every row cross this connection: a remote host needs an
  // explicit TLS decision ("false" only for a private network), and a verified certificate
  const dbHost = typeof config.DB_HOST === 'string' ? config.DB_HOST.trim() : ''
  const localDb = ['', 'localhost', '127.0.0.1', '::1'].includes(dbHost) || dbHost.startsWith('/')
  if (!localDb && (config.DB_SSL === undefined || String(config.DB_SSL).trim() === '')) {
    problems.push(
      `DB_SSL must be set for the remote database host in ${env} (true, or false on a private network)`
    )
  }

  // Credentials, reset and verification links travel over these connections
  for (const key of [
    'SMTP_REQUIRE_TLS',
    'SMTP_TLS_REJECT_UNAUTHORIZED',
    'DB_SSL_REJECT_UNAUTHORIZED'
  ]) {
    if (String(config[key]).trim().toLowerCase() === 'false') {
      problems.push(`${key}=false is only allowed in development and test`)
    }
  }
  return problems
}

/** For an application that sends mail */
export function emailProblems(config: Record<string, unknown>, env: string): string[] {
  const problems: string[] = []

  // Emailed links would otherwise point at localhost
  const publicUrl = config.APP_PUBLIC_URL
  if (typeof publicUrl !== 'string' || !/^https?:\/\/[^\s/]+/.test(publicUrl)) {
    problems.push(`APP_PUBLIC_URL must be the site's http(s) URL in ${env}`)
  }

  // Unset, mail goes to the development test inbox: resets and verifications would
  // never reach anyone
  const smtpHost = typeof config.SMTP_HOST === 'string' ? config.SMTP_HOST.trim() : ''
  if (!smtpHost || smtpHost === 'smtp.ethereal.email') {
    problems.push(`SMTP_HOST must be the real mail server in ${env}`)
  }
  return problems
}
