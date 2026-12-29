import { BullModule } from '@nestjs/bullmq'

import { BaseJobData } from '@core/queues/jobs/types'

export enum AuthQueueName {
  SESSION_CLEANUP = 'session-cleanup-queue',
  ACCOUNT_SECURITY = 'account-security-queue'
}

export const AuthQueues = BullModule.registerQueue(
  { name: AuthQueueName.SESSION_CLEANUP, defaultJobOptions: { attempts: 3 } },
  {
    name: AuthQueueName.ACCOUNT_SECURITY,
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } }
  }
)

export enum SessionCleanupJobType {
  CLEANUP_EXPIRED = 'cleanup-expired-sessions',
  CLEANUP_RESET_TOKENS = 'cleanup-expired-reset-tokens'
}

export enum AccountSecurityJobType {
  UNLOCK_ACCOUNT = 'unlock-account',
  RESET_FAILED_ATTEMPTS = 'reset-failed-attempts',
  CHECK_EXPIRED_LOCKS = 'check-expired-locks'
}

export interface UnlockAccountJobData extends BaseJobData {
  userId: string
  reason: 'AUTO_UNLOCK' | 'ADMIN_UNLOCK'
  lockedAt: Date
}

export interface ResetFailedAttemptsJobData extends BaseJobData {
  userId: string
  lastFailedAttempt: Date
  /** The counter when the reset was scheduled: a different value means newer failures */
  failedAttempts?: number
}

export interface CheckExpiredLocksJobData extends BaseJobData {
  batchSize?: number
}
