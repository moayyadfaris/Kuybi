/**
 * Kuybi and Kuybi Service together: sign in once in Kuybi, use the token in the service,
 * which has its own database and shares only Redis with Kuybi.
 */
import { INestApplication, INestApplicationContext } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import { generateKeyPairSync, randomUUID } from 'crypto'
import Redis from 'ioredis'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { DataSource } from 'typeorm'

import { configureApp } from '@core/app/app.setup'
import { KuybiKeys } from '@core/service-auth'

import { Actor, createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'
import { resetDatabase } from '../../helpers/reset-database'
import { testConfig } from '../../test.config'

const TABLES = ['sessions', 'user_roles', 'role_permissions', 'users', 'roles', 'permissions']
const NOTES = '/api/v1/notes'

describe('Kuybi and Kuybi Service', () => {
  const dir = mkdtempSync(join(tmpdir(), 'two-editions-'))
  const database = `${testConfig.database.database}_service`
  let kuybi: HttpTestApp
  let service: INestApplication
  let worker: INestApplicationContext
  let schema: DataSource
  let redis: Redis
  let ann: Actor
  let bob: Actor
  let admin: Actor

  const http = () => request(service.getHttpServer())
  const as = ({ auth }: Actor) => ({
    post: (body: object, path = NOTES) => http().post(path).set(auth).send(body),
    get: (path = '') =>
      http()
        .get(NOTES + path)
        .set(auth),
    patch: (path: string, body: object) =>
      http()
        .patch(NOTES + path)
        .set(auth)
        .send(body),
    delete: (path: string) =>
      http()
        .delete(NOTES + path)
        .set(auth)
  })
  const write = async (actor: Actor, body = 'one two three') =>
    (await as(actor).post({ title: 'A note', body }).expect(201)).body.data
  const counted = async (actor: Actor, id: string): Promise<number> => {
    for (let i = 0; i < 60; i++) {
      const { wordCount } = (await as(actor).get(`/${id}`).expect(200)).body.data
      if (wordCount !== null) return wordCount
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('the worker did not count the words')
  }

  beforeAll(async () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const file = join(dir, 'keys.json')
    const jwk = { ...privateKey.export({ format: 'jwk' }), kid: 'k1' }
    writeFileSync(file, JSON.stringify({ keys: [jwk] }))
    kuybi = await createHttpTestApp([], {
      resetTables: TABLES,
      auth: { jwtKeysFile: file, jwtActiveKey: 'k1' }
    })
    await kuybi.app.listen(0, '127.0.0.1')
    const { port } = kuybi.app.getHttpServer().address() as AddressInfo
    ann = await kuybi.signUp('ann@two-editions.test', 'user')
    bob = await kuybi.signUp('bob@two-editions.test', 'user')
    admin = await kuybi.signUp('admin@two-editions.test', 'admin')

    await kuybi.dataSource.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`)
    await kuybi.dataSource.query(`CREATE DATABASE "${database}"`)
    const { host, username, password } = testConfig.database
    Object.assign(process.env, {
      ENV_FILE: '/dev/null',
      NODE_ENV: 'test',
      CORS_ORIGIN: '*',
      LOG_DIR: join(dir, 'logs'),
      LOG_LEVEL: 'silent',
      KUYBI_URL: `http://127.0.0.1:${port}`,
      DB_HOST: host,
      DB_PORT: String(testConfig.database.port),
      DB_USERNAME: username,
      DB_PASSWORD: password,
      DB_NAME: database,
      REDIS_HOST: testConfig.redis.host,
      REDIS_PORT: String(testConfig.redis.port),
      REDIS_DB: String(testConfig.redis.db),
      REDIS_QUEUE_DB: String(testConfig.redis.queueDb)
    })

    // After the settings above: these read them while loading
    schema = (await import('@service/database/data-source')).ServiceDataSource
    await schema.initialize()
    await schema.runMigrations({ transaction: 'each' })

    const { AppModule } = await import('@service/app.module')
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile()
    service = moduleRef.createNestApplication({ logger: false })
    configureApp(service)
    await service.init()
    await service.get(KuybiKeys).refresh()

    const { WorkerModule } = await import('@service/worker.module')
    worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false })
    redis = new Redis({ ...testConfig.redis, db: testConfig.redis.queueDb })
  }, 60_000)

  afterAll(async () => {
    await worker?.close()
    await service?.close()
    await schema?.destroy()
    redis?.disconnect()
    await kuybi.dataSource.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`)
    await resetDatabase(kuybi.dataSource, TABLES)
    await kuybi.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('has its own small database, in step with its migrations', async () => {
    const rows: { table_name: string }[] = await schema.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`
    )
    expect(rows.map(row => row.table_name)).toEqual([
      'idempotency_keys',
      'migrations',
      'notes',
      'outbox_messages'
    ])
    const pending = await schema.driver.createSchemaBuilder().log()
    expect(pending.upQueries.map(({ query }) => query)).toEqual([])
  })

  it('recognizes someone who signed in to Kuybi, and nobody else', async () => {
    const note = await write(ann)
    expect(note).toMatchObject({ userId: ann.user.id, title: 'A note', wordCount: null })
    await http().get(NOTES).expect(401)
  })

  it('counts the words in the worker, again after each change', async () => {
    const { id, updatedAt } = await write(ann, 'one two  three\nfour')
    expect(await counted(ann, id)).toBe(4)
    expect((await as(ann).get(`/${id}`)).body.data.updatedAt).toBe(updatedAt)

    await as(ann).patch(`/${id}`, { body: 'just two' }).expect(200)
    expect(await counted(ann, id)).toBe(2)
    await as(ann).patch(`/${id}`, { title: 'Renamed' }).expect(200)
    expect((await as(ann).get(`/${id}`)).body.data).toMatchObject({
      title: 'Renamed',
      wordCount: 2
    })
  })

  it("keeps its jobs apart from Kuybi's on the shared Redis", async () => {
    const { id } = await write(ann)
    await counted(ann, id)
    const keys = await redis.keys('*notes-queue*')
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.filter(key => !key.startsWith('bull-kuybi-service:'))).toEqual([])
  })

  it("hides someone else's note as if it did not exist", async () => {
    const { id } = await write(ann)
    const missing = `/${randomUUID()}`
    for (const path of [`/${id}`, missing]) {
      await as(bob).get(path).expect(404)
      await as(bob).patch(path, { title: 'Mine' }).expect(404)
      await as(bob).delete(path).expect(404)
    }
    const listed = (await as(bob).get().expect(200)).body.data
    expect(listed).toEqual([])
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
    const res = await as(ann).post({ title: 'x', body: 'x', userId: bob.user.id }).expect(201)
    expect(res.body.data.userId).toBe(ann.user.id)
  })

  it('creates a note once when the request is repeated with the same key', async () => {
    const send = () =>
      as(ann).post({ title: 'Once', body: '' }).set('Idempotency-Key', 'two-editions-1')
    const first = await send().expect(201)
    const second = await send().expect(201)
    expect(second.body.data.id).toBe(first.body.data.id)
  })

  it('is ready once it has the keys, and says what it depends on', async () => {
    const { body } = await http().get('/api/health/ready').expect(200)
    expect(JSON.stringify(body)).toContain('sign_in_keys')
  })

  // What happens after a sign-out is checked by scripts/check-editions.js: here both apps
  // share one process, and with it passport's strategies, so Kuybi cannot be asked for real
  it('deletes a note for good', async () => {
    const { id } = await write(ann)
    await as(ann).delete(`/${id}`).expect(204)
    await as(ann).get(`/${id}`).expect(404)
  })
})
