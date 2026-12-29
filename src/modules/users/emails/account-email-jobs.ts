import { BaseEmailJobData } from '@core/queues/jobs/email-jobs'

/** Job names on the email queue. Jobs already queued carry them: do not rename. */
export enum AccountEmailJob {
  SEND_WELCOME = 'send-welcome',
  SEND_VERIFICATION = 'send-verification',
  SEND_VERIFIED_SUCCESS = 'send-verified-success',
  SEND_PASSWORD_RESET = 'send-password-reset',
  SEND_PASSWORD_CHANGED = 'send-password-changed',
  SEND_ACCOUNT_LOCKED = 'send-account-locked',
  SEND_ACCOUNT_UNLOCKED = 'send-account-unlocked'
}

/**
 * Welcome email job data
 */
export interface WelcomeEmailJobData extends BaseEmailJobData {
  verificationLink: string
}

/**
 * Email verification job data
 */
export interface VerificationEmailJobData extends BaseEmailJobData {
  verificationLink: string
  expiresIn?: string
}

/**
 * Email verified success job data
 */
export interface VerifiedSuccessEmailJobData extends BaseEmailJobData {
  loginUrl: string
}

/**
 * Password reset email job data
 */
export interface PasswordResetEmailJobData extends BaseEmailJobData {
  resetLink: string
  expiresIn?: string
}

/**
 * Password changed email job data
 */
export interface PasswordChangedEmailJobData extends BaseEmailJobData {
  changeTime: Date
  ipAddress?: string
}

/** Dates are ISO strings: job data is stored as JSON */
export interface AccountLockedEmailJobData extends BaseEmailJobData {
  lockedAt: string
  lockedUntil: string
  failedAttempts: number
}

export interface AccountUnlockedEmailJobData extends BaseEmailJobData {
  unlockedAt: string
  unlockType: 'automatic' | 'manual'
  previousAttempts?: number
}
