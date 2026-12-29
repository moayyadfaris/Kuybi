import { BullModule } from '@nestjs/bullmq'

export enum AttachmentQueueName {
  ATTACHMENT_PROCESSING = 'attachment-processing-queue'
}

export const AttachmentQueues = BullModule.registerQueue({
  name: AttachmentQueueName.ATTACHMENT_PROCESSING,
  defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } }
})

export enum AttachmentJobType {
  PROCESS_IMAGE = 'process-image',
  /** Hourly: deletes direct uploads initiated but never completed */
  REMOVE_ABANDONED_UPLOADS = 'remove-abandoned-uploads'
}
