import { getQueueToken } from '@nestjs/bullmq'
import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import { context, propagation, ROOT_CONTEXT } from '@opentelemetry/api'
import { errorMessage } from '@shared/utils/error.util'
import { withTimeout } from '@shared/utils/resilience'
import { Queue } from 'bullmq'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'
import { DataSource, LessThan } from 'typeorm'

import { OutboxMessage } from './outbox-message.entity'

const POLL_INTERVAL_MS = 1000
const BATCH_SIZE = 50
/** After this many failed dispatches a message is parked as 'failed' for inspection */
const MAX_DISPATCH_ATTEMPTS = 10
const PRUNE_INTERVAL_MS = 60 * 60 * 1000
const KEEP_DISPATCHED_DAYS = 7

/** 2s, 4s, 8s ... capped at 5 minutes */
export function dispatchBackoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 1000, 5 * 60 * 1000)
}

/**
 * Moves pending outbox messages into BullMQ (worker process only).
 *
 * Rows are claimed with FOR UPDATE SKIP LOCKED, so several workers can relay in
 * parallel without handing out the same message. The message id is the BullMQ jobId:
 * if a worker dies after queueing but before marking the row, the retry is a no-op
 * while the job is still in Redis.
 *
 * Each dispatch has a time budget: while Redis is unreachable BullMQ holds the command
 * and never settles it, which would keep the batch's row locks (and the relay, and a
 * shutdown) waiting. A dispatch that runs out of time counts as failed (backoff), and the
 * rest of the batch is left for a later cycle without spending an attempt.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout
  private running = false
  private lastPrune = 0
  private readonly queues = new Map<string, Queue>()
  /** Time a single dispatch (BullMQ add) may take */
  protected dispatchTimeoutMs = 5000

  constructor(
    private readonly dataSource: DataSource,
    private readonly moduleRef: ModuleRef,
    @InjectPinoLogger(OutboxRelay.name)
    private readonly logger: PinoLogger
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), POLL_INTERVAL_MS)
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer)
  }

  private async tick(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while ((await this.relayBatch()) === BATCH_SIZE) {
        // keep draining while there is a backlog
      }
      if (Date.now() - this.lastPrune > PRUNE_INTERVAL_MS) {
        await this.prune()
        this.lastPrune = Date.now()
      }
    } catch (error) {
      this.logger.error({ error: errorMessage(error) }, 'Outbox relay cycle failed')
    } finally {
      this.running = false
    }
  }

  /** Dispatches one batch of due messages; returns how many were claimed */
  async relayBatch(): Promise<number> {
    return this.dataSource.transaction(async manager => {
      const messages = await manager
        .getRepository(OutboxMessage)
        .createQueryBuilder('message')
        .where('message.status = :status', { status: 'pending' })
        .andWhere('message.availableAt <= now()')
        .orderBy('message.availableAt', 'ASC')
        .limit(BATCH_SIZE)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getMany()

      for (const message of messages) {
        // Redis is not answering: try the rest later
        if (!(await this.dispatch(message))) break
      }
      if (messages.length > 0) {
        await manager.save(messages)
      }
      return messages.length
    })
  }

  /** Queues one message; false when it timed out (Redis unreachable) */
  private async dispatch(message: OutboxMessage): Promise<boolean> {
    let timedOut = false
    try {
      // Queue the job inside the recording request's trace: BullMQ telemetry then makes
      // its producer span a child of that request and carries the context into the job
      const parent = message.traceContext
        ? propagation.extract(ROOT_CONTEXT, message.traceContext)
        : context.active()
      await withTimeout(
        () =>
          context.with(parent, () =>
            this.queueFor(message.queue).add(message.jobName, message.payload, {
              ...message.jobOptions,
              jobId: message.id
            })
          ),
        this.dispatchTimeoutMs,
        () => (timedOut = true)
      )
      message.status = 'dispatched'
      message.dispatchedAt = new Date()
      // The job has the data now; the row must not keep secrets (emailed links) for days
      message.payload = {}
      message.lastError = null
      return true
    } catch (error) {
      message.attempts += 1
      message.lastError = errorMessage(error)
      if (message.attempts >= MAX_DISPATCH_ATTEMPTS) {
        message.status = 'failed'
        this.logger.error(
          {
            messageId: message.id,
            queue: message.queue,
            job: message.jobName,
            error: message.lastError
          },
          'Outbox message could not be dispatched; parked as failed'
        )
      } else {
        message.availableAt = new Date(Date.now() + dispatchBackoffMs(message.attempts))
        this.logger.warn(
          { messageId: message.id, attempts: message.attempts, error: message.lastError },
          'Outbox dispatch failed; will retry'
        )
      }
      return !timedOut
    }
  }

  private queueFor(name: string): Queue {
    let queue = this.queues.get(name)
    if (!queue) {
      queue = this.moduleRef.get<Queue>(getQueueToken(name), { strict: false })
      this.queues.set(name, queue)
    }
    return queue
  }

  /** Deletes dispatched messages older than KEEP_DISPATCHED_DAYS */
  async prune(): Promise<number> {
    const cutoff = new Date(Date.now() - KEEP_DISPATCHED_DAYS * 24 * 60 * 60 * 1000)
    const result = await this.dataSource
      .getRepository(OutboxMessage)
      .delete({ status: 'dispatched', dispatchedAt: LessThan(cutoff) })
    return result.affected ?? 0
  }
}
