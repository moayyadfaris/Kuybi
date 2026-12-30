import { ConflictException, Injectable } from '@nestjs/common'
import { ErrorCode } from '@shared/errors'
import { AsyncLocalStorage } from 'node:async_hooks'
import { EntityManager } from 'typeorm'

import { IdempotencyKey } from './idempotency-key.entity'

/** What identifies the saved work, usually the id of the created row */
type Reference = string | number

/** Records the reference in the transaction that saves the work */
export type SaveReference<R extends Reference> = (
  manager: EntityManager,
  reference: R
) => Promise<void>

/**
 * Lets a request with an Idempotency-Key save its work at most once (docs/adr/0005).
 * The reference to the work is stored with the key in the work's own transaction, so a
 * repeat knows about the work even if everything after the commit failed.
 */
@Injectable()
export class IdempotentWork {
  private readonly current = new AsyncLocalStorage<IdempotencyKey>()

  /** Runs `handler` as the request that holds this key (the interceptor) */
  run<T>(held: IdempotencyKey, handler: () => T): T {
    return this.current.run(held, handler)
  }

  /**
   * Does `work`, or `load`s it when an earlier attempt of this request already saved it.
   * Everything that writes, and every check that may answer differently the second time,
   * belongs inside `work`. It must call `save(manager, id)` in its transaction. Without
   * an Idempotency-Key the work runs each time and `save` does nothing.
   *
   * `name` tells several works of one request apart.
   */
  async once<T, R extends Reference>(
    name: string,
    work: (save: SaveReference<R>) => Promise<T>,
    load: (reference: R) => Promise<T>
  ): Promise<T> {
    const held = this.current.getStore()
    if (held && Object.hasOwn(held.work, name)) return load(held.work[name] as R)
    return work(async (manager, reference) => {
      if (held) await this.record(held, manager, name, reference)
    })
  }

  private async record(
    held: IdempotencyKey,
    manager: EntityManager,
    name: string,
    reference: Reference
  ): Promise<void> {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new Error('Idempotent work must be recorded in the transaction that saves it')
    }
    // Renews the lease too: a repeat waiting for this row must not take the key over
    const result = await manager
      .createQueryBuilder()
      .update(IdempotencyKey)
      .set({
        work: () => '"work" || CAST(:reference AS jsonb)',
        lockedAt: () => 'clock_timestamp()'
      })
      .where('id = :id', { id: held.id })
      .andWhere('"lockId" = :lockId', { lockId: held.lockId })
      .andWhere('status = :status', { status: 'in_progress' })
      .setParameter('reference', JSON.stringify({ [name]: reference }))
      .execute()
    // Too slow: a repeat holds the key now and does the work. This rolls ours back.
    if (!result.affected) {
      throw new ConflictException({
        code: ErrorCode.IDEMPOTENCY_IN_PROGRESS,
        message: 'Another request with this Idempotency-Key took over'
      })
    }
  }
}
