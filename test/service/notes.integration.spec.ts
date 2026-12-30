/** The example feature over real HTTP, PostgreSQL and Redis, with its worker */
import { NoteRepository } from '@service/modules/notes/repositories/note.repository'
import { randomUUID } from 'node:crypto'

import { IdempotencyService } from '@core/idempotency'

import { Person, ServiceApp, startService } from './service-app'

const NOTES = '/api/v1/notes'

describe('Notes', () => {
  let service: ServiceApp
  let ann: Person
  let bob: Person
  let admin: Person

  const as = ({ auth }: Person) => ({
    post: (body: object) => service.http().post(NOTES).set(auth).send(body),
    get: (path = '') =>
      service
        .http()
        .get(NOTES + path)
        .set(auth),
    patch: (path: string, body: object) =>
      service
        .http()
        .patch(NOTES + path)
        .set(auth)
        .send(body),
    delete: (path: string) =>
      service
        .http()
        .delete(NOTES + path)
        .set(auth)
  })
  const write = async (person: Person, body = 'one two three') =>
    (await as(person).post({ title: 'A note', body }).expect(201)).body.data
  const counted = async (person: Person, id: string): Promise<number> => {
    for (let i = 0; i < 60; i++) {
      const { wordCount } = (await as(person).get(`/${id}`).expect(200)).body.data
      if (wordCount !== null) return wordCount
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('the worker did not count the words')
  }

  beforeAll(async () => {
    service = await startService()
    ann = service.person('user')
    bob = service.person('user')
    admin = service.person('admin')
  }, 60_000)

  afterAll(() => service?.close())

  it('has migrations that match its entities', async () => {
    const pending = await service.dataSource.driver.createSchemaBuilder().log()
    expect(pending.upQueries.map(({ query }) => query)).toEqual([])
  })

  it('recognizes someone who signed in to Kuybi, and nobody else', async () => {
    const note = await write(ann)
    expect(note).toMatchObject({ userId: ann.id, title: 'A note', wordCount: null })
    await service.http().get(NOTES).expect(401)
    await as(service.person('a-role-not-listed')).get().expect(403)
  })

  it('counts the words in the worker, again after each change', async () => {
    const { id, updatedAt } = await write(ann, 'one two  three\nfour')
    expect(await counted(ann, id)).toBe(4)
    expect((await as(ann).get(`/${id}`)).body.data.updatedAt).toBe(updatedAt)

    await as(ann).patch(`/${id}`, { body: 'just two' }).expect(200)
    expect(await counted(ann, id)).toBe(2)
    await as(ann).patch(`/${id}`, { title: 'Renamed' }).expect(200)
    const { data } = (await as(ann).get(`/${id}`)).body
    expect(data).toMatchObject({ title: 'Renamed', wordCount: 2 })
  })

  it("hides someone else's note as if it did not exist", async () => {
    const { id } = await write(ann)
    for (const path of [`/${id}`, `/${randomUUID()}`]) {
      await as(bob).get(path).expect(404)
      await as(bob).patch(path, { title: 'Mine' }).expect(404)
      await as(bob).delete(path).expect(404)
    }
    expect((await as(bob).get().expect(200)).body.data).toEqual([])

    await as(admin).get(`/${id}`).expect(200)
    const all: { id: string }[] = (await as(admin).get().expect(200)).body.data
    expect(all.map(note => note.id)).toContain(id)
  })

  it('refuses input it cannot store', async () => {
    const { id } = await write(ann)
    await as(ann).post({ title: '', body: 'x' }).expect(400)
    await as(ann).post({ title: 'x' }).expect(400)
    await as(ann).patch(`/${id}`, { title: null }).expect(400)
    await as(ann).patch(`/${id}`, {}).expect(200)
    await as(ann).get('/not-a-uuid').expect(400)
  })

  it('takes the owner from the token, never from the request', async () => {
    const res = await as(ann).post({ title: 'x', body: 'x', userId: bob.id }).expect(201)
    expect(res.body.data.userId).toBe(ann.id)
  })

  it('creates a note once when the request is repeated with the same key', async () => {
    const key = randomUUID()
    const send = () => as(ann).post({ title: 'Once', body: '' }).set('Idempotency-Key', key)
    const first = await send().expect(201)
    const second = await send().expect(201)
    expect(second.body.data.id).toBe(first.body.data.id)
  })

  it('creates it once also when the answer failed after the note was saved', async () => {
    const send = (key: string) => as(ann).post({ title: key, body: '' }).set('Idempotency-Key', key)
    const saved = async (title: string) =>
      (await service.dataSource.query('SELECT id FROM notes WHERE title = $1', [title])).map(
        (row: { id: string }) => row.id
      )

    // A 500 after the commit
    const transaction = NoteRepository.prototype.transaction
    jest.spyOn(NoteRepository.prototype, 'transaction').mockImplementationOnce(async function (
      this: NoteRepository,
      ...args
    ) {
      await transaction.apply(this, args)
      throw new Error('connection lost')
    } as typeof transaction)
    await send('failed').expect(500)
    const afterFailure = await send('failed').expect(201)
    expect(await saved('failed')).toEqual([afterFailure.body.data.id])

    // The process died before it stored the outcome
    const complete = jest.spyOn(IdempotencyService.prototype, 'complete')
    complete.mockRejectedValue(new Error('gone'))
    await send('died').expect(201)
    complete.mockRestore()
    await service.dataSource.query(
      `UPDATE idempotency_keys SET "lockedAt" = now() - interval '2 minutes' WHERE key = 'died'`
    )
    const afterDeath = await send('died').expect(201)
    expect(await saved('died')).toEqual([afterDeath.body.data.id])
  })

  it('is ready once it has the keys of Kuybi', async () => {
    const { body } = await service.http().get('/api/health/ready').expect(200)
    expect(JSON.stringify(body)).toContain('sign_in_keys')
  })

  it('notices a sign-out at once where it asks, and at expiry elsewhere', async () => {
    const cat = service.person('user')
    const [first, second] = [await write(cat), await write(cat)]
    await as(cat).delete(`/${first.id}`).expect(204)
    await as(cat).get(`/${first.id}`).expect(404)

    cat.signOut()
    await as(cat).get(`/${second.id}`).expect(200)
    const refused = await as(cat).delete(`/${second.id}`).expect(401)
    expect(refused.body.code).toBe('AUTH_SESSION_ENDED')
  })
})
