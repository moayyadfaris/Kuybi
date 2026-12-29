import { Injectable } from '@nestjs/common'
import { EmailEnqueueOptions, EmailQueueService } from '@infrastructure/email'
import { maskEmail } from '@shared/utils/redact.util'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'

import {
  AccountEmailJob,
  AccountLockedEmailJobData,
  AccountUnlockedEmailJobData,
  PasswordChangedEmailJobData,
  PasswordResetEmailJobData,
  VerificationEmailJobData,
  VerifiedSuccessEmailJobData,
  WelcomeEmailJobData
} from './account-email-jobs'

/**
 * Queues the emails about a person's account (AccountEmailSender sends them, in the
 * worker). Here and not in auth, because both modules send them and auth depends on users.
 */
@Injectable()
export class AccountEmails {
  constructor(
    private readonly emailQueue: EmailQueueService,
    @InjectPinoLogger(AccountEmails.name)
    private readonly logger: PinoLogger
  ) {}

  /**
   * Queue a welcome email
   */
  async queueWelcomeEmail(
    to: string,
    userName: string,
    verificationLink: string,
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: WelcomeEmailJobData = {
      to,
      userName,
      verificationLink
    }

    const jobId = await this.emailQueue.enqueue(AccountEmailJob.SEND_WELCOME, jobData, options)

    this.logger.info(
      {
        jobId,
        jobType: AccountEmailJob.SEND_WELCOME,
        to: maskEmail(to)
      },
      'Welcome email queued'
    )

    return jobId
  }

  /**
   * Queue a verification email
   */
  async queueVerificationEmail(
    to: string,
    userName: string,
    verificationLink: string,
    expiresIn?: string,
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: VerificationEmailJobData = {
      to,
      userName,
      verificationLink,
      expiresIn
    }

    const jobId = await this.emailQueue.enqueue(AccountEmailJob.SEND_VERIFICATION, jobData, options)

    this.logger.info(
      {
        jobId,
        jobType: AccountEmailJob.SEND_VERIFICATION,
        to: maskEmail(to)
      },
      'Verification email queued'
    )

    return jobId
  }

  /**
   * Queue a verified success email
   */
  async queueVerifiedSuccessEmail(
    to: string,
    userName: string,
    loginUrl: string,
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: VerifiedSuccessEmailJobData = {
      to,
      userName,
      loginUrl
    }

    const jobId = await this.emailQueue.enqueue(
      AccountEmailJob.SEND_VERIFIED_SUCCESS,
      jobData,
      options
    )

    this.logger.info(
      {
        jobId,
        jobType: AccountEmailJob.SEND_VERIFIED_SUCCESS,
        to: maskEmail(to)
      },
      'Verified success email queued'
    )

    return jobId
  }

  /**
   * Queue a password reset email
   */
  async sendPasswordResetEmail(
    data: {
      to: string
      firstName: string
      resetLink: string
      resetToken: string
      expiresInMinutes: number
    },
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: PasswordResetEmailJobData = {
      to: data.to,
      userName: data.firstName,
      resetLink: data.resetLink,
      expiresIn: `${data.expiresInMinutes} minutes`
    }

    const jobId = await this.emailQueue.enqueue(
      AccountEmailJob.SEND_PASSWORD_RESET,
      jobData,
      options
    )

    this.logger.info(
      {
        jobId,
        jobType: AccountEmailJob.SEND_PASSWORD_RESET,
        to: maskEmail(data.to)
      },
      'Password reset email queued'
    )

    return jobId
  }

  /**
   * Queue a password changed confirmation email
   */
  async sendPasswordChangedEmail(
    data: {
      to: string
      firstName: string
      resetTime: string
      resetIpAddress: string
    },
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: PasswordChangedEmailJobData = {
      to: data.to,
      userName: data.firstName,
      changeTime: new Date(data.resetTime),
      ipAddress: data.resetIpAddress
    }

    const jobId = await this.emailQueue.enqueue(
      AccountEmailJob.SEND_PASSWORD_CHANGED,
      jobData,
      options
    )

    this.logger.info(
      {
        jobId,
        jobType: AccountEmailJob.SEND_PASSWORD_CHANGED,
        to: maskEmail(data.to)
      },
      'Password changed email queued'
    )

    return jobId
  }

  async queueAccountLockedEmail(
    data: {
      to: string
      userName: string
      lockedAt: Date
      lockedUntil: Date
      failedAttempts: number
    },
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: AccountLockedEmailJobData = {
      to: data.to,
      userName: data.userName,
      lockedAt: data.lockedAt.toISOString(),
      lockedUntil: data.lockedUntil.toISOString(),
      failedAttempts: data.failedAttempts
    }
    return this.emailQueue.enqueue(AccountEmailJob.SEND_ACCOUNT_LOCKED, jobData, {
      priority: 1,
      ...options
    })
  }

  async queueAccountUnlockedEmail(
    data: {
      to: string
      userName: string
      unlockedAt: Date
      unlockType: 'automatic' | 'manual'
      previousAttempts?: number
    },
    options?: EmailEnqueueOptions
  ): Promise<string> {
    const jobData: AccountUnlockedEmailJobData = {
      to: data.to,
      userName: data.userName,
      unlockedAt: data.unlockedAt.toISOString(),
      unlockType: data.unlockType,
      previousAttempts: data.previousAttempts
    }
    return this.emailQueue.enqueue(AccountEmailJob.SEND_ACCOUNT_UNLOCKED, jobData, options)
  }
}
