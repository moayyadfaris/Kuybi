import { Type } from 'class-transformer'
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator'

import {
  BaseEnvironment,
  baseProblems,
  emailProblems,
  IsBooleanText,
  refuseInDeployment,
  secretProblems,
  validateEnvironment
} from '@core/config/validation'

/** The variables of Kuybi's own features */
class KuybiEnvironment extends BaseEnvironment {
  @IsString()
  @IsOptional()
  JWT_SECRET?: string

  @IsString()
  @IsOptional()
  JWT_ACCESS_EXPIRES_IN?: string

  // Shared sign-in: TokenKeyring checks the file and the key when the app starts
  @IsString()
  @IsOptional()
  JWT_KEYS_FILE?: string

  @IsString()
  @IsOptional()
  JWT_ACTIVE_KEY?: string

  @IsString()
  @IsOptional()
  JWT_ISSUER?: string

  @IsString()
  @IsOptional()
  JWT_AUDIENCE?: string

  // Sessions one user may hold at once
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  SESSION_MAX_PER_USER?: number

  // Session and refresh-token lifetime: a number and d, h or m (30d, 12h, 90m)
  @Matches(/^\d+[dhm]$/)
  @IsOptional()
  JWT_REFRESH_EXPIRES_IN?: string

  @IsString()
  @IsOptional()
  S3_BUCKET?: string

  @IsString()
  @IsOptional()
  S3_REGION?: string

  @IsString()
  @IsOptional()
  S3_BASE_URL?: string

  @IsString()
  @IsOptional()
  S3_UPLOAD_PREFIX?: string

  @IsBooleanText()
  @IsOptional()
  AUDIT_ENABLED?: string

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  AUDIT_RETENTION_DAYS?: number

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  AUDIT_CRITICAL_RETENTION_DAYS?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  S3_TIMEOUT_MS?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  S3_CIRCUIT_BREAKER_FAILURES?: number

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  S3_CIRCUIT_BREAKER_RESET_MS?: number

  @IsBooleanText()
  @IsOptional()
  REQUIRE_VERIFIED_EMAIL?: string

  @IsBooleanText()
  @IsOptional()
  ACCOUNT_LOCKOUT_ENABLED?: string

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  ACCOUNT_LOCKOUT_MAX_ATTEMPTS?: number

  // Milliseconds
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  ACCOUNT_LOCKOUT_DURATION?: number

  // Milliseconds
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  ACCOUNT_LOCKOUT_RESET_PERIOD?: number

  @IsBooleanText()
  @IsOptional()
  ACCOUNT_LOCKOUT_NOTIFY_LOCK?: string

  @IsBooleanText()
  @IsOptional()
  ACCOUNT_LOCKOUT_NOTIFY_UNLOCK?: string

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  PASSWORD_CHANGE_COOLDOWN_HOURS?: number

  @IsBooleanText()
  @IsOptional()
  ENABLE_BREACH_DETECTION?: string

  @IsBooleanText()
  @IsOptional()
  ATTACHMENT_ASYNC_PROCESSING?: string

  // Megabytes of multipart uploads a process holds in memory at once
  @Type(() => Number)
  @IsInt()
  @Min(110)
  @IsOptional()
  ATTACHMENT_MAX_IN_FLIGHT_MB?: number

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  STORY_KEEP_AUTO_VERSIONS?: number

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  BULL_BOARD_PORT?: number
}

export function validate(config: Record<string, unknown>) {
  const validated = validateEnvironment(KuybiEnvironment, config)
  assertProductionSecrets(config)
  return validated
}

/** Refuses a deployed Kuybi whose settings are only acceptable locally */
export function assertProductionSecrets(config: Record<string, unknown>): void {
  refuseInDeployment(config, env => [
    ...secretProblems(config, ['JWT_SECRET', 'DB_PASSWORD'], env),
    ...baseProblems(config, env),
    ...emailProblems(config, env)
  ])
}
