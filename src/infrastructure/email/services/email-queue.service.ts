import { InjectQueue } from '@nestjs/bullmq'
import { Injectable } from '@nestjs/common'
import { maskEmail } from '@shared/utils/redact.util'
import { Queue } from 'bullmq'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'
import { EntityManager } from 'typeorm'

import { OutboxService } from '@core/outbox'
import {
  CustomEmailJobData,
  DEFAULT_EMAIL_JOB_OPTIONS,
  EmailJobOptions,
  SEND_CUSTOM_EMAIL
} from '@core/queues/jobs/email-jobs'
import { QueueName } from '@core/queues/jobs/types'

export interface EmailJobStatus {
  id?: string
  name: string
  data: unknown
  state: string
  attemptsMade: number
  processedOn?: number
  finishedOn?: number
  failedReason?: string
}

export interface EmailQueueStats {
  waiting: number
  active: number
  completed: number
  failed: number
  delayed: number
  total: number
}

/** Job options, plus the transaction the email belongs to */
export type EmailEnqueueOptions = EmailJobOptions & {
  /**
   * EntityManager of the caller's transaction: the email is sent if and only if that
   * transaction commits (e.g. the user row and the welcome email)
   */
  manager?: EntityManager
}

/**
 * Email Queue Service
 *
 * Emails are recorded in the transactional outbox and reach the email queue through
 * OutboxRelay, so a Redis outage cannot lose them and a rolled-back transaction cannot
 * send them. Returned ids are outbox message ids, which are also the BullMQ job ids.
 */
@Injectable()
export class EmailQueueService {
  constructor(
    @InjectQueue(QueueName.EMAIL) private readonly emailQueue: Queue,
    private readonly outbox: OutboxService,
    @InjectPinoLogger(EmailQueueService.name)
    private readonly logger: PinoLogger
  ) {}

  /**
   * Queue a custom email
   */
  async queueCustomEmail(data: CustomEmailJobData, options?: EmailEnqueueOptions): Promise<string> {
    const jobId = await this.enqueue(SEND_CUSTOM_EMAIL, data, options)

    this.logger.info(
      {
        jobId,
        jobType: SEND_CUSTOM_EMAIL,
        to: maskEmail(data.to),
        subject: data.subject
      },
      'Custom email queued'
    )

    return jobId
  }

  /** Queues a job that EmailJobHandlers knows by this name */
  enqueue(name: string, data: object, options: EmailEnqueueOptions = {}): Promise<string> {
    const { manager, delay, ...jobOptions } = options
    return this.outbox.enqueue(
      {
        queue: QueueName.EMAIL,
        name,
        data,
        options: { ...DEFAULT_EMAIL_JOB_OPTIONS, ...jobOptions },
        delayMs: delay
      },
      manager
    )
  }

  /**
   * Get job status by ID
   */
  async getJobStatus(jobId: string): Promise<EmailJobStatus | null> {
    const job = await this.emailQueue.getJob(jobId)

    if (!job) {
      return null
    }

    const state = await job.getState()

    return {
      id: job.id,
      name: job.name,
      data: job.data,
      state,
      attemptsMade: job.attemptsMade,
      processedOn: job.processedOn,
      finishedOn: job.finishedOn,
      failedReason: job.failedReason
    }
  }

  /**
   * Get queue statistics
   */
  async getQueueStats(): Promise<EmailQueueStats> {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      this.emailQueue.getWaitingCount(),
      this.emailQueue.getActiveCount(),
      this.emailQueue.getCompletedCount(),
      this.emailQueue.getFailedCount(),
      this.emailQueue.getDelayedCount()
    ])

    return {
      waiting,
      active,
      completed,
      failed,
      delayed,
      total: waiting + active + completed + failed + delayed
    }
  }

  /**
   * Retry a failed job
   */
  async retryJob(jobId: string): Promise<void> {
    const job = await this.emailQueue.getJob(jobId)

    if (!job) {
      throw new Error(`Job ${jobId} not found`)
    }

    await job.retry()

    this.logger.info(
      {
        jobId,
        jobType: job.name
      },
      'Email job manually retried'
    )
  }

  /**
   * Remove a job from the queue
   */
  async removeJob(jobId: string): Promise<void> {
    const job = await this.emailQueue.getJob(jobId)

    if (!job) {
      throw new Error(`Job ${jobId} not found`)
    }

    await job.remove()

    this.logger.info(
      {
        jobId,
        jobType: job.name
      },
      'Email job removed from queue'
    )
  }

  /**
   * Clean completed jobs older than specified age
   */
  async cleanCompletedJobs(olderThanMs: number = 24 * 60 * 60 * 1000): Promise<void> {
    await this.emailQueue.clean(olderThanMs, 100, 'completed')

    this.logger.info(
      {
        olderThanMs
      },
      'Cleaned completed email jobs'
    )
  }

  /**
   * Clean failed jobs older than specified age
   */
  async cleanFailedJobs(olderThanMs: number = 7 * 24 * 60 * 60 * 1000): Promise<void> {
    await this.emailQueue.clean(olderThanMs, 500, 'failed')

    this.logger.info(
      {
        olderThanMs
      },
      'Cleaned failed email jobs'
    )
  }
}
