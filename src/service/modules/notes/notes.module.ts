import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { IdempotencyModule } from '@core/idempotency'
import { OutboxModule } from '@core/outbox'
import { QueuesModule } from '@core/queues/queues.module'

import { NotesController } from './controllers/notes.controller'
import { Note } from './entities/note.entity'
import { NotesProcessor } from './jobs/notes.processor'
import { NoteQueues } from './jobs/notes-queues'
import { NoteRepository } from './repositories/note.repository'
import { NotesService } from './services/notes.service'

@Module({
  imports: [TypeOrmModule.forFeature([Note]), IdempotencyModule, OutboxModule, NoteQueues],
  controllers: [NotesController],
  providers: [NoteRepository, NotesService],
  exports: [NoteRepository]
})
export class NotesModule {}

/** Imported only by the worker: a processor starts taking jobs once it exists */
@Module({
  imports: [TypeOrmModule.forFeature([Note]), QueuesModule, NoteQueues],
  providers: [NoteRepository, NotesProcessor]
})
export class NotesJobsModule {}
