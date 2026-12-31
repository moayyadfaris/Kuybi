import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { context, propagation } from '@opentelemetry/api'
import { EntityManager, type QueryDeepPartialEntity, Repository } from 'typeorm'

import { OutboxJobOptions, OutboxMessage } from './outbox-message.entity'

export interface OutboxJob<T extends object = Record<string, unknown>> {
  /** Name of a queue registered in the worker */
  queue: string
  /** BullMQ job name */
  name: string
  data: T
  options?: OutboxJobOptions
  /** Dispatch no earlier than this many milliseconds from now */
  delayMs?: number
}

/**
 * Records background jobs durably instead of adding them to Redis directly.
 *
 * Pass the EntityManager of the transaction that makes the change: the job then exists
 * if and only if that transaction commits. Without one the message is committed on its
 * own, which still survives a Redis outage. Delivery is at-least-once.
 */
@Injectable()
export class OutboxService {
  constructor(
    @InjectRepository(OutboxMessage)
    private readonly repository: Repository<OutboxMessage>
  ) {}

  async enqueue<T extends object>(job: OutboxJob<T>, manager?: EntityManager): Promise<string> {
    const repository = manager ? manager.getRepository(OutboxMessage) : this.repository
    const { identifiers } = await repository.insert({
      queue: job.queue,
      jobName: job.name,
      payload: job.data as QueryDeepPartialEntity<Record<string, unknown>>,
      jobOptions: job.options ?? {},
      // On the database clock, like the relay's check: servers' clocks differ
      availableAt: () =>
        `clock_timestamp() + ${Number(job.delayMs ?? 0)} * interval '1 millisecond'`,
      traceContext: currentTraceContext()
    })
    return identifiers[0].id as string
  }
}

/** The active trace context as W3C headers; null when there is none (tracing off) */
export function currentTraceContext(): Record<string, string> | null {
  const carrier: Record<string, string> = {}
  propagation.inject(context.active(), carrier)
  return carrier.traceparent ? carrier : null
}
