import { InjectQueue } from '@nestjs/bullmq'
import { Injectable, OnModuleInit } from '@nestjs/common'
import { Queue } from 'bullmq'

import { AttachmentJobType, AttachmentQueueName } from './attachments-queues'

/**
 * The attachments module's recurring jobs (worker process only; upserted by id, so the
 * schedule exists once however many workers start). The abandoned-upload cleanup used to
 * be an @Cron in every API instance.
 */
@Injectable()
export class AttachmentsJobsScheduler implements OnModuleInit {
  constructor(
    @InjectQueue(AttachmentQueueName.ATTACHMENT_PROCESSING)
    private readonly queue: Queue
  ) {}

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'abandoned-uploads-hourly',
      { pattern: '15 * * * *', tz: 'UTC' },
      { name: AttachmentJobType.REMOVE_ABANDONED_UPLOADS, data: {} }
    )
  }
}
