import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'

import { RecordScope } from '@core/authorization'
import { CacheService } from '@core/cache/services/cache.service'
import { BaseRepository } from '@core/database/repositories/base.repository'

import { Note } from '../entities/note.entity'

@Injectable()
export class NoteRepository extends BaseRepository<Note> {
  protected entityName = 'note'

  constructor(@InjectRepository(Note) repository: Repository<Note>, cacheService: CacheService) {
    super(repository, cacheService)
  }

  /** A page of the notes in `scope`, newest first */
  list(scope: RecordScope, page: number, limit: number): Promise<Note[]> {
    if (!scope.all && scope.anyOf.length === 0) return Promise.resolve([])
    return this.cached(this.buildCacheKey('list', JSON.stringify(scope), page, limit), () =>
      this.repository.find({
        where: scope.all ? {} : scope.anyOf,
        order: { createdAt: 'DESC', id: 'ASC' },
        skip: page * limit,
        take: limit
      })
    )
  }

  /** Stores the count of `body`, unless the note was changed since: that has its own job */
  async setWordCount(id: string, body: string, wordCount: number): Promise<void> {
    await this.repository.update(
      { id, body },
      // Counting is not a change to the note
      { wordCount, updatedAt: () => '"updatedAt"' }
    )
    await this.invalidateCacheByEntityId(id)
  }
}
