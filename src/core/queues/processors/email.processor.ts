import { InjectQueue, Processor } from '@nestjs/bullmq'
import { Injectable } from '@nestjs/common'
import { EmailJobHandlers, EmailService } from '@infrastructure/email'
import { errorMessage, errorStack } from '@shared/utils/error.util'
import { maskEmail } from '@shared/utils/redact.util'
import { Job, Queue } from 'bullmq'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'

import { BaseEmailJobData, CustomEmailJobData, SEND_CUSTOM_EMAIL } from '../jobs/email-jobs'
import { QueueName } from '../jobs/types'

import { BaseProcessor } from './base.processor'

/** Job data fields that hold live links or message bodies */
const SECRET_FIELD = /link|token|html|text/i

/**
 * Email Queue Processor
 *
 * Processes email jobs from the email queue with retry logic
 * and comprehensive error handling
 */
@Processor(QueueName.EMAIL, {
  concurrency: 5, // Process up to 5 emails concurrently
  // At most 500 emails a minute per worker, below typical SMTP provider limits
  limiter: { max: 500, duration: 60_000 }
})
@Injectable()
export class EmailProcessor extends BaseProcessor {
  constructor(
    emailService: EmailService,
    private readonly handlers: EmailJobHandlers,
    @InjectPinoLogger(EmailProcessor.name)
    logger: PinoLogger,
    @InjectQueue(QueueName.DEAD_LETTER)
    deadLetterQueue: Queue
  ) {
    super(logger, deadLetterQueue)
    handlers.add(SEND_CUSTOM_EMAIL, ({ to, subject, html, text }: CustomEmailJobData) =>
      emailService.sendMail({ to, subject, html, text })
    )
    this.logger.info('EmailProcessor initialized - ready to process email jobs')
  }

  /**
   * Sends the email with the handler registered for the job's name
   */
  async process(job: Job<BaseEmailJobData>): Promise<void> {
    const startTime = Date.now()

    this.logger.info(
      {
        jobId: job.id,
        jobType: job.name,
        attempt: job.attemptsMade + 1,
        to: maskEmail(job.data.to)
      },
      'Processing email job'
    )

    try {
      await this.handlers.get(job.name)(job.data)

      const duration = Date.now() - startTime

      this.logger.info(
        {
          jobId: job.id,
          jobType: job.name,
          to: maskEmail(job.data.to),
          duration
        },
        'Email job completed successfully'
      )
    } catch (error) {
      const duration = Date.now() - startTime

      this.logger.error(
        {
          jobId: job.id,
          jobType: job.name,
          to: maskEmail(job.data.to),
          attempt: job.attemptsMade + 1,
          error: errorMessage(error),
          stack: errorStack(error),
          duration
        },
        'Email job failed'
      )

      throw error // Re-throw to trigger retry
    }
  }

  /**
   * Dead letters are kept until handled by hand: drop the live links (reset, verification)
   * and message bodies, keep what identifies the email
   */
  protected getDeadLetterData(job: Job<BaseEmailJobData>): unknown {
    return Object.fromEntries(
      Object.entries(job.data).map(([key, value]) => [
        key,
        SECRET_FIELD.test(key) ? '[REDACTED]' : value
      ])
    )
  }
}
