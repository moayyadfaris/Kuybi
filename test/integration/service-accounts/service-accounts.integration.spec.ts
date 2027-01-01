/**
 * Service-to-service sign-in, Kuybi's side: who may manage accounts, the life of a secret,
 * what a service's token says, and that it opens nothing in Kuybi.
 */
import { ThrottlerModule } from '@nestjs/throttler'
import { generateKeyPairSync } from 'crypto'
import jwt from 'jsonwebtoken'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AuditLog, AuditStatus } from '@modules/audit/entities'
import { ServiceAccountsModule } from '@modules/service-accounts'

import { Actor, createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'
import { resetDatabase } from '../../helpers/reset-database'

const TABLES = [
  'service_secrets',
  'service_accounts',
  'audit_logs',
  'sessions',
  'user_roles',
  'role_permissions',
  'users',
  'roles',
  'permissions'
]
const ACCOUNTS = '/api/v1/service-accounts'
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })

describe('Service accounts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'service-accounts-'))
  let t: HttpTestApp
  let root: Actor

  const create = async (name: string): Promise<{ secret: string; secrets: { id: string }[] }> =>
    (await t.http().post(ACCOUNTS).set(root.auth).send({ name }).expect(201)).body.data
  const askFor = (fields: Record<string, string>, app = t) =>
    app
      .http()
      .post('/oauth/token')
      .type('form')
      .send({ grant_type: 'client_credentials', audience: 'billing', ...fields })
  const tokenFor = (name: string, secret: string) =>
    askFor({ client_id: name, client_secret: secret })
  const find = async (name: string) =>
    (await t.http().get(ACCOUNTS).set(root.auth).expect(200)).body.data.find(
      (account: { name: string }) => account.name === name
    )
  const auditOf = (entityId: string) =>
    t.dataSource.getRepository(AuditLog).find({ where: { entityId }, order: { createdAt: 'ASC' } })

  beforeAll(async () => {
    const file = join(dir, 'keys.json')
    const jwk = { ...privateKey.export({ format: 'jwk' }), kid: 'k1' }
    writeFileSync(file, JSON.stringify({ keys: [jwk] }))
    t = await createHttpTestApp(
      [ServiceAccountsModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      { resetTables: TABLES, auth: { jwtKeysFile: file, jwtActiveKey: 'k1' } }
    )
    root = await t.signUp('root@service-accounts.test', 'super-admin')
  })

  afterAll(async () => {
    await resetDatabase(t.dataSource, TABLES)
    await t.close()
    rmSync(dir, { recursive: true })
  })

  describe('managing accounts', () => {
    it('is closed to everyone without the permission, admins included', async () => {
      const admin = await t.signUp('admin@service-accounts.test', 'admin')
      await t.http().get(ACCOUNTS).expect(401)
      await t.http().get(ACCOUNTS).set(admin.auth).expect(403)
      await t.http().post(ACCOUNTS).set(admin.auth).send({ name: 'sneaky' }).expect(403)
    })

    it('shows a secret once and stores only its hash', async () => {
      const { secret } = await create('once')
      expect(secret).toMatch(/^kuybi_svc_[\w-]{43}$/)
      expect(JSON.stringify(await find('once'))).not.toMatch(/kuybi_svc_|sha256/)
      const [row] = await t.dataSource.query(
        `SELECT s.hash FROM service_secrets s JOIN service_accounts a ON a.id = s."accountId"
          WHERE a.name = 'once'`
      )
      expect(row.hash).toMatch(/^sha256\$[0-9a-f]{64}$/)
    })

    it.each(['Orders', 'a_b', '-a', 'a--b', '1a', 'a'.repeat(41), ''])(
      'refuses the name "%s"',
      name => t.http().post(ACCOUNTS).set(root.auth).send({ name }).expect(400)
    )

    it('never gives a name to a second service, even after deletion', async () => {
      await create('unique')
      const again = () => t.http().post(ACCOUNTS).set(root.auth).send({ name: 'unique' })
      await again().expect(409)
      await t.http().delete(`${ACCOUNTS}/unique`).set(root.auth).expect(204)
      expect(await find('unique')).toBeUndefined()
      await again().expect(409)
    })

    it('creates one account when two requests come at once', async () => {
      const answers = await Promise.all(
        [1, 2].map(() => t.http().post(ACCOUNTS).set(root.auth).send({ name: 'twin' }))
      )
      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409])
    })

    it('never has more than two secrets, also when asked at once', async () => {
      await create('two')
      const answers = await Promise.all(
        [1, 2, 3].map(() => t.http().post(`${ACCOUNTS}/two/secrets`).set(root.auth))
      )
      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409])
    })

    it('answers 404 for an unknown service, and for a secret of another one', async () => {
      const { secrets } = await create('owner')
      await create('other')
      await t.http().patch(`${ACCOUNTS}/nobody`).set(root.auth).send({}).expect(404)
      await t.http().delete(`${ACCOUNTS}/other/secrets/${secrets[0].id}`).set(root.auth).expect(404)
    })
  })

  describe('tokens', () => {
    it('names the caller and the one service it is for, and nothing about a person', async () => {
      const { secret } = await create('orders')
      const res = await tokenFor('orders', secret).expect(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.body).toEqual({
        access_token: expect.any(String),
        token_type: 'Bearer',
        expires_in: 600
      })
      const claims = jwt.verify(res.body.access_token, publicKey, {
        algorithms: ['ES256']
      }) as jwt.JwtPayload
      expect(claims).toEqual({
        sub: 'service:orders',
        aud: 'kuybi:billing',
        iss: 'kuybi',
        iat: expect.any(Number),
        exp: claims.iat! + 600
      })
    })

    it('opens nothing in Kuybi', async () => {
      const { secret } = await create('visitor')
      const { body } = await tokenFor('visitor', secret).expect(200)
      const auth = { Authorization: `Bearer ${body.access_token}` }
      await t.http().get('/api/v1/auth/session/check').set(auth).expect(401)
      await t.http().get(ACCOUNTS).set(auth).expect(401)
    })

    it('takes name and secret from HTTP Basic too', async () => {
      const { secret } = await create('basic')
      await askFor({}).auth('basic', secret).expect(200)
      await askFor({}).auth('basic', 'wrong').expect(401)
    })

    it('answers the same for a wrong secret, an unknown and a stopped service', async () => {
      const { secret } = await create('stopped')
      const stop = (isActive: boolean) =>
        t.http().patch(`${ACCOUNTS}/stopped`).set(root.auth).send({ isActive }).expect(200)
      const wrong = await tokenFor('stopped', 'wrong').expect(401)
      const unknown = await tokenFor('unknown', secret).expect(401)
      await stop(false)
      const stopped = await tokenFor('stopped', secret).expect(401)
      expect(wrong.body).toEqual({
        error: 'invalid_client',
        error_description: expect.any(String)
      })
      expect([unknown.body, stopped.body]).toEqual([wrong.body, wrong.body])
      await stop(true)
      await tokenFor('stopped', secret).expect(200)
    })

    it('replaces a secret without a failed request, and shows which one is used', async () => {
      const first = await create('rotating')
      const added = await t.http().post(`${ACCOUNTS}/rotating/secrets`).set(root.auth).expect(201)
      const second = added.body.data
      await tokenFor('rotating', first.secret).expect(200)
      expect((await find('rotating')).secrets).toMatchObject([
        { id: first.secrets[0].id, lastUsedAt: expect.any(String) },
        { id: second.id, lastUsedAt: null }
      ])
      await tokenFor('rotating', second.secret).expect(200)
      await t
        .http()
        .delete(`${ACCOUNTS}/rotating/secrets/${first.secrets[0].id}`)
        .set(root.auth)
        .expect(204)
      await tokenFor('rotating', first.secret).expect(401)
      await tokenFor('rotating', second.secret).expect(200)
    })

    it('explains other mistakes in the form of the standard', async () => {
      const { secret } = await create('clumsy')
      const own = { client_id: 'clumsy', client_secret: secret }
      const grant = await askFor({ ...own, grant_type: 'password' }).expect(400)
      const audience = await askFor({ ...own, audience: 'Not A Name' }).expect(400)
      expect([grant.body.error, audience.body.error]).toEqual([
        'unsupported_grant_type',
        'invalid_target'
      ])
      await t.http().post('/oauth/token').expect(400)
    })

    it('limits wrong secrets, but never refuses the right one', async () => {
      const { secret } = await create('attacked')
      const statuses: number[] = []
      for (let i = 0; i < 12; i++) statuses.push((await tokenFor('attacked', 'guess')).status)
      expect(statuses).toEqual([...Array(10).fill(401), 429, 429])
      await tokenFor('attacked', secret).expect(200)
      const refusals = (await auditOf('attacked')).filter(
        ({ status }) => status === AuditStatus.FAILURE
      )
      expect(refusals).toHaveLength(10)
    })
  })

  it('records every change with who made it, and no secret', async () => {
    const { secret, secrets } = await create('audited')
    await t.http().patch(`${ACCOUNTS}/audited`).set(root.auth).send({ isActive: false }).expect(200)
    const added = await t.http().post(`${ACCOUNTS}/audited/secrets`).set(root.auth).expect(201)
    const old = `${ACCOUNTS}/audited/secrets/${secrets[0].id}`
    await t.http().delete(old).set(root.auth).expect(204)
    await t.http().delete(`${ACCOUNTS}/audited`).set(root.auth).expect(204)

    const entries = await auditOf('audited')
    expect(entries.map(({ description }) => description)).toEqual([
      'audited: service added',
      'audited: service changed',
      'audited: secret added',
      'audited: secret removed',
      'audited: service deleted'
    ])
    expect(new Set(entries.map(({ userId }) => userId))).toEqual(new Set([root.user.id]))
    expect(JSON.stringify(entries)).not.toContain(secret)
    expect(JSON.stringify(entries)).not.toContain(added.body.data.secret)
  })

  it('says so when shared sign-in is off', async () => {
    const { secret } = await create('early')
    const off = await createHttpTestApp([ServiceAccountsModule])
    try {
      const res = await askFor({ client_id: 'early', client_secret: secret }, off).expect(503)
      expect(res.body.error_description).toContain('JWT_KEYS_FILE')
    } finally {
      await off.close()
    }
  })
})
