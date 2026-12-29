import type { KeepJobs } from 'bullmq'

/** The job that sends a ready-made message; others are named by the feature that owns them */
export const SEND_CUSTOM_EMAIL = 'send-custom'

/**
 * Base email job data
 */
export interface BaseEmailJobData {
  to: string
  userName?: string
  metadata?: Record<string, unknown>
}

/**
 * Custom email job data
 */
export interface CustomEmailJobData extends BaseEmailJobData {
  subject: string
  html?: string
  text?: string
}

/**
 * Email job options
 */
export interface EmailJobOptions {
  priority?: number
  delay?: number
  attempts?: number
  backoff?: {
    type: 'exponential' | 'fixed'
    delay: number
  }
  removeOnComplete?: boolean | number | KeepJobs
  removeOnFail?: boolean | number | KeepJobs
}

/**
 * Default email job options
 */
export const DEFAULT_EMAIL_JOB_OPTIONS: EmailJobOptions = {
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 5000 // 5 seconds base delay
  },
  // Email jobs carry live reset and verification links: keep them only briefly. A sent
  // job stays 10 minutes so a re-dispatched outbox message (same job id) is still
  // recognized and not sent twice; a failed one stays a day for inspection (the
  // dead-letter copy has the links redacted).
  removeOnComplete: { age: 10 * 60 },
  removeOnFail: { age: 24 * 60 * 60 }
}
