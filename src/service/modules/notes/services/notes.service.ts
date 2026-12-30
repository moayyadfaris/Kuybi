import { Injectable, NotFoundException } from '@nestjs/common'
import { EntityManager } from 'typeorm'

import { Action, asSubject, recordScope } from '@core/authorization'
import { IdempotentWork } from '@core/idempotency'
import { OutboxService } from '@core/outbox'
import { ServiceAbilities, ServiceUser } from '@core/service-auth'

import { Subject } from '../../../auth/permissions'
import { CreateNoteDto, ListNotesQueryDto, UpdateNoteDto } from '../dto/note.dto'
import { Note } from '../entities/note.entity'
import { NoteJobType, NoteQueueName } from '../jobs/notes-queues'
import { NoteRepository } from '../repositories/note.repository'

/** Columns that permission conditions may use (src/auth/permissions.ts) */
const SCOPE_COLUMNS = ['userId']

@Injectable()
export class NotesService {
  constructor(
    private readonly notes: NoteRepository,
    private readonly abilities: ServiceAbilities,
    private readonly outbox: OutboxService,
    private readonly idempotentWork: IdempotentWork
  ) {}

  /** Once for each Idempotency-Key: a repeat gets the note that the first request saved */
  create(dto: CreateNoteDto, user: ServiceUser): Promise<Note> {
    return this.idempotentWork.once<Note, string>(
      'note',
      save =>
        this.notes.transaction(
          async manager => {
            const note = await manager.save(Note, { ...dto, userId: user.id, wordCount: null })
            await this.countWords(note.id, manager)
            await save(manager, note.id)
            return note
          },
          { touched: [] }
        ),
      id => this.get(id, user)
    )
  }

  /** The notes this user may read, by the same permissions that a single read checks */
  list({ page = 0, limit = 50 }: ListNotesQueryDto, user: ServiceUser): Promise<Note[]> {
    const ability = this.abilities.createForUser(user)
    const scope = recordScope(ability, Action.Read, Subject.Note, SCOPE_COLUMNS)
    return this.notes.list(scope, page, limit)
  }

  /** 404 for someone else's note too, so that the answer does not reveal it exists */
  async get(id: string, user: ServiceUser, action = Action.Read): Promise<Note> {
    const note = await this.notes.findById(id)
    if (!note || !this.abilities.createForUser(user).can(action, asSubject(Subject.Note, note))) {
      throw new NotFoundException('Note not found')
    }
    return note
  }

  async update(id: string, dto: UpdateNoteDto, user: ServiceUser): Promise<Note> {
    await this.get(id, user, Action.Update)
    return this.notes.transaction(
      async manager => {
        const recount = dto.body !== undefined
        await manager.update(Note, id, { ...dto, ...(recount ? { wordCount: null } : {}) })
        if (recount) await this.countWords(id, manager)
        const note = await manager.findOneBy(Note, { id })
        if (!note) throw new NotFoundException('Note not found')
        return note
      },
      { touched: [id] }
    )
  }

  async remove(id: string, user: ServiceUser): Promise<void> {
    await this.get(id, user, Action.Delete)
    await this.notes.delete(id)
  }

  /** In the caller's transaction: the job runs if and only if the change is saved */
  private async countWords(noteId: string, manager: EntityManager): Promise<void> {
    await this.outbox.enqueue(
      { queue: NoteQueueName.NOTES, name: NoteJobType.COUNT_WORDS, data: { noteId } },
      manager
    )
  }
}
