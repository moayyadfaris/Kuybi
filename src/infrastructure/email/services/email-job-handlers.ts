import { Injectable } from '@nestjs/common'

import { BaseEmailJobData } from '@core/queues/jobs/email-jobs'

type Handler<T extends BaseEmailJobData> = (data: T) => Promise<void>

/**
 * How to send each kind of email, by job name. A feature adds its own in a constructor, so
 * that they are known before the worker takes its first job.
 */
@Injectable()
export class EmailJobHandlers {
  private readonly handlers = new Map<string, Handler<BaseEmailJobData>>()

  add<T extends BaseEmailJobData>(jobName: string, handler: Handler<T>): void {
    this.handlers.set(jobName, handler as Handler<BaseEmailJobData>)
  }

  get(jobName: string): Handler<BaseEmailJobData> {
    const handler = this.handlers.get(jobName)
    if (!handler) throw new Error(`Unknown email job type: ${jobName}`)
    return handler
  }
}
