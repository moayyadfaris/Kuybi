/** Queues of the base. A feature defines its own next to its jobs (`<module>-queues.ts`). */
export enum QueueName {
  EMAIL = 'email-queue',
  DEAD_LETTER = 'dead-letter-queue'
}

/**
 * Base Job Data Interface
 */
export interface BaseJobData {
  triggeredBy?: string
  reason?: string
  timestamp?: string
}
