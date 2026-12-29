import type { RedisOptions } from 'ioredis'

/**
 * Connection options BullMQ needs on top of the app's Redis settings (host, port,
 * password and REDIS_QUEUE_DB come from configuration.ts): blocking commands must not
 * give up after a few retries.
 */
export const queueConnectionOptions = {
  maxRetriesPerRequest: null,
  enableReadyCheck: false
} satisfies RedisOptions

/**
 * Default job options (retries, backoff, retention); a queue may override them where it is
 * registered. Rate limits are worker settings in BullMQ, set on the processor that needs one
 * (@Processor(..., { limiter })); BullMQ has no job timeout option, so a processor that must
 * not run long enforces its own time budget.
 */
export const queueConfig = {
  // Default job options applied to all queues
  defaultJobOptions: {
    attempts: 3, // Retry failed jobs up to 3 times
    backoff: {
      type: 'exponential' as const,
      delay: 2000 // 2 seconds initial delay, doubles each retry
    },
    removeOnComplete: {
      age: 24 * 3600, // Keep completed jobs for 24 hours
      count: 1000 // Keep last 1000 completed jobs
    },
    removeOnFail: {
      age: 7 * 24 * 3600, // Keep failed jobs for 7 days
      count: 5000 // Keep last 5000 failed jobs
    }
  }
}
