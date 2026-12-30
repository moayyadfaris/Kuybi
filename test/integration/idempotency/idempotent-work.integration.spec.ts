/**
 * IdempotentWork on PostgreSQL: the reference is stored with the work or not at all, and
 * only by the attempt that holds the key.
 */
import { ENTITIES } from '@app/database/entities'
import { DataSource } from 'typeorm'

import { IdempotencyService } from '@core/idempotency/idempotency.service'
import { IdempotencyKey } from '@core/idempotency/idempotency-key.entity'
import { IdempotentWork } from '@core/idempotency/idempotent-work.service'

import { testConfig } from '../../test.config'

describe('IdempotentWork (PostgreSQL)', () => {
  let dataSource: DataSource
  let keys: IdempotencyService
  const work = new IdempotentWork()

  const begin = async () => {
    const result = await keys.begin('u1:POST /x', 'k', 'hash')
    if (result.kind !== 'started') throw new Error(`expected started, not ${result.kind}`)
    return result.record
  }
  const abandon = () =>
    dataSource.query(`UPDATE idempotency_keys SET "lockedAt" = now() - interval '2 minutes'`)
  const rows = () => dataSource.query('SELECT id FROM idempotent_work_test ORDER BY id')

  /** Inserts a row, as a service would; `then` runs in the same transaction */
  const insert = (held: IdempotencyKey, id: number, then = async () => {}) =>
    work.run(held, () =>
      work.once<string, number>(
        'row',
        save =>
          dataSource.transaction(async manager => {
            await manager.query('INSERT INTO idempotent_work_test VALUES ($1)', [id])
            await save(manager, id)
            await then()
            return `inserted ${id}`
          }),
        async found => `found ${found}`
      )
    )

  beforeAll(async () => {
    const { host, port, username, password, database } = testConfig.database
    dataSource = await new DataSource({
      type: 'postgres',
      host,
      port,
      username,
      password,
      database,
      entities: ENTITIES
    }).initialize()
    keys = new IdempotencyService(dataSource.getRepository(IdempotencyKey))
    await dataSource.query('CREATE TABLE idempotent_work_test (id int)')
  })
  beforeEach(() =>
    dataSource.query('DELETE FROM idempotency_keys; DELETE FROM idempotent_work_test')
  )
  afterAll(async () => {
    await dataSource.query('DELETE FROM idempotency_keys; DROP TABLE idempotent_work_test')
    await dataSource.destroy()
  })

  it('finds the work of an attempt that failed after its commit, without a wait', async () => {
    const first = await begin()
    expect(await insert(first, 1)).toBe('inserted 1')
    await keys.release(first.id, first.lockId)

    expect(await insert(await begin(), 2)).toBe('found 1')
    expect(await rows()).toEqual([{ id: 1 }])
  })

  it('finds the work of an attempt that died, once its lease ran out', async () => {
    await insert(await begin(), 1)
    expect((await keys.begin('u1:POST /x', 'k', 'hash')).kind).toBe('in_progress')

    await abandon()
    expect(await insert(await begin(), 2)).toBe('found 1')
  })

  it('forgets the reference when the transaction rolls back', async () => {
    const first = await begin()
    const failing = insert(first, 1, () => Promise.reject(new Error('no')))
    await expect(failing).rejects.toThrow('no')
    await keys.release(first.id, first.lockId)

    expect(await insert(await begin(), 2)).toBe('inserted 2')
    expect(await rows()).toEqual([{ id: 2 }])
  })

  it('rolls back an attempt whose key was taken over', async () => {
    const slow = await begin()
    await abandon()
    const repeat = await begin()

    await expect(insert(slow, 1)).rejects.toMatchObject({ status: 409 })
    expect(await insert(repeat, 2)).toBe('inserted 2')
    await expect(insert(slow, 3)).rejects.toMatchObject({ status: 409 })
    expect(await rows()).toEqual([{ id: 2 }])
  })

  it('does not hand over a key while its work is being saved', async () => {
    const slow = await begin()
    await abandon()
    let repeat: ReturnType<IdempotencyService['begin']> | undefined
    await insert(slow, 1, async () => {
      // Waits for the row this transaction has locked
      repeat = keys.begin('u1:POST /x', 'k', 'hash')
      await new Promise(resolve => setTimeout(resolve, 200))
    })
    expect((await repeat)?.kind).toBe('in_progress')
  })

  it('keeps several works of one request apart', async () => {
    const held = await begin()
    const one = (name: string, id: number) =>
      work.run(held, () =>
        work.once<string, number>(
          name,
          save => dataSource.transaction(async m => (await save(m, id), 'saved')),
          async found => `found ${found}`
        )
      )
    await Promise.all([one('a', 1), one('b', 2)])
    await abandon()
    expect((await begin()).work).toEqual({ a: 1, b: 2 })
  })

  it('refuses to record outside a transaction', async () => {
    const held = await begin()
    const outside = work.run(held, () =>
      work.once<void, number>(
        'row',
        save => save(dataSource.manager, 1),
        async () => {}
      )
    )
    await expect(outside).rejects.toThrow('transaction')
  })

  it('runs each time, and records nothing, without a key', async () => {
    const plain = () =>
      work.once<string, number>(
        'row',
        save => dataSource.transaction(async m => (await save(m, 1), 'ran')),
        async () => 'found'
      )
    expect([await plain(), await plain()]).toEqual(['ran', 'ran'])
    expect(await dataSource.getRepository(IdempotencyKey).count()).toBe(0)
  })
})
