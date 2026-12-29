import { BullModule } from '@nestjs/bullmq'

export enum ContentQueueName {
  CONTENT_PUBLISHING = 'content-publishing-queue'
}

export const ContentQueues = BullModule.registerQueue({
  name: ContentQueueName.CONTENT_PUBLISHING,
  defaultJobOptions: { attempts: 2 }
})

export enum ContentJobType {
  PUBLISH_DUE = 'publish-due-content'
}
