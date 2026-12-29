import { BullModule } from '@nestjs/bullmq'

export enum NoteQueueName {
  NOTES = 'notes-queue'
}

export const NoteQueues = BullModule.registerQueue({ name: NoteQueueName.NOTES })

export enum NoteJobType {
  COUNT_WORDS = 'count-words'
}

export interface CountWordsJobData {
  noteId: string
}
