import { BullModule } from '@nestjs/bullmq'

export enum StoryQueueName {
  VERSION_CLEANUP = 'version-cleanup-queue'
}

export const StoryQueues = BullModule.registerQueue({
  name: StoryQueueName.VERSION_CLEANUP,
  defaultJobOptions: { attempts: 2 }
})

export enum VersionCleanupJobType {
  PRUNE_AUTO = 'prune-auto-versions'
}
