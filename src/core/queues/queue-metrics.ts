import { Injectable, OnModuleInit } from '@nestjs/common'
import { DiscoveryService } from '@nestjs/core'
import { Gauge, register } from '@prometheus-io/client'
import { Queue } from 'bullmq'

const QUEUE_JOBS = 'queue_jobs'
const STATES = ['waiting', 'active', 'delayed', 'failed', 'completed'] as const

/** The queues the gauge reads; the latest module's (tests boot several in one process) */
let tracked: Queue[] = []

/**
 * Queue depths on /metrics, read from Redis at scrape time:
 * queue_jobs{queue, state} for every queue registered in this process and waiting / active / delayed / failed /
 * completed. Dead letters (queue="dead-letter-queue") are jobs that failed every attempt
 * and stay until someone handles them; a growing waiting count elsewhere means the
 * worker is down or behind.
 *
 * Alert rules: docs/observability/alerts/queues.rules.yml
 */
@Injectable()
export class QueueMetrics implements OnModuleInit {
  constructor(private readonly discovery: DiscoveryService) {}

  onModuleInit(): void {
    // A queue registered by several modules has several instances: read it once
    const queues = this.discovery
      .getProviders()
      .map(provider => provider.instance as unknown)
      .filter((instance): instance is Queue => instance instanceof Queue)
    tracked = [...new Map(queues.map(queue => [queue.name, queue])).values()]

    if (register.getSingleMetric(QUEUE_JOBS)) return
    new Gauge({
      name: QUEUE_JOBS,
      help: 'Jobs per queue and state',
      labelNames: ['queue', 'state'],
      async collect() {
        this.reset()
        await Promise.all(
          tracked.map(async queue => {
            const counts = await queue.getJobCounts(...STATES)
            for (const state of STATES) this.set({ queue: queue.name, state }, counts[state] ?? 0)
          })
        )
      }
    })
  }
}
