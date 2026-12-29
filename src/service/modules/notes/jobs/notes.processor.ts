import { InjectQueue, Processor } from '@nestjs/bullmq'
import { Job, Queue } from 'bullmq'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'

import { QueueName } from '@core/queues/jobs/types'
import { BaseProcessor } from '@core/queues/processors/base.processor'

import { NoteRepository } from '../repositories/note.repository'

import { CountWordsJobData, NoteJobType, NoteQueueName } from './notes-queues'

/** Work that does not have to finish before the request is answered */
@Processor(NoteQueueName.NOTES)
export class NotesProcessor extends BaseProcessor {
  constructor(
    private readonly notes: NoteRepository,
    @InjectPinoLogger(NotesProcessor.name)
    logger: PinoLogger,
    @InjectQueue(QueueName.DEAD_LETTER)
    deadLetterQueue: Queue
  ) {
    super(logger, deadLetterQueue)
  }

  async process(job: Job<CountWordsJobData>): Promise<void> {
    if (job.name !== NoteJobType.COUNT_WORDS) throw new Error(`Unknown job: ${job.name}`)

    const note = await this.notes.findById(job.data.noteId, { bypassCache: true })
    // Deleted before the job ran
    if (!note) return
    await this.notes.setWordCount(note.id, note.body, note.body.match(/\S+/g)?.length ?? 0)
  }
}
