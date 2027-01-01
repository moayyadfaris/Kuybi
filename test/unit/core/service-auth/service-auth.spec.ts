/**
 * A service trusting Kuybi's sign-in, over real HTTP against a stand-in for Kuybi: which
 * tokens it accepts, and what it answers when Kuybi or its keys are not there.
 */
import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { Test } from '@nestjs/testing'
import { createHmac, generateKeyPairSync, KeyObject } from 'crypto'
import jwt from 'jsonwebtoken'
import { createServer, Server } from 'node:http'
import { AddressInfo } from 'node:net'
import request from 'supertest'

import { GetUser, JwtAuthGuard } from '@core/auth'
import { AbilityGuard, Action, CheckAbility } from '@core/authorization'
import { EventsModule } from '@core/events'
import { KuybiKeys, RequireLiveSession, ServiceAuthModule, ServiceUser } from '@core/service-auth'

@Controller()
class ProbeController {
  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@GetUser() user: ServiceUser) {
    return user
  }

  @Get('notes')
  @UseGuards(JwtAuthGuard, AbilityGuard)
  @CheckAbility({ action: Action.Read, subject: 'Note' })
  notes() {
    return 'notes'
  }

  @Get('payment')
  @RequireLiveSession()
  payment() {
    return 'paid'
  }
}

const pair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' })
const published = (key: KeyObject, kid: string) => ({ ...key.export({ format: 'jwk' }), kid })

describe('ServiceAuthModule', () => {
  const k1 = pair()
  const k2 = pair()
  let kuybi: Server
  let url: string
  /** What the stand-in answers; undefined closes the connection */
  let keys: unknown[] | undefined
  let session: number | undefined
  let keyRequests: number
  let sessionTokens: (string | undefined)[]
  let app: INestApplication

  beforeAll(async () => {
    kuybi = createServer((req, res) => {
      if (req.url === '/.well-known/jwks.json') {
        keyRequests++
        if (!keys) return res.destroy()
        return res.end(JSON.stringify({ keys }))
      }
      sessionTokens.push(req.headers.authorization)
      if (!session) return res.destroy()
      res.statusCode = req.url === '/api/v1/auth/session/check' ? session : 404
      return res.end()
    })
    await new Promise<void>(resolve => kuybi.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(kuybi.address() as AddressInfo).port}`
  })

  afterAll(() => new Promise(resolve => kuybi.close(resolve)))

  beforeEach(() => {
    keys = [published(k1.publicKey, 'k1')]
    session = 204
    keyRequests = 0
    sessionTokens = []
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await app?.close()
  })

  const start = async () => {
    const signIn = { url, issuer: 'kuybi', audience: 'kuybi' }
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ signIn })] }),
        EventsModule,
        ServiceAuthModule.forRoot({ reader: [{ action: Action.Read, subject: 'Note' }] })
      ],
      controllers: [ProbeController]
    }).compile()
    moduleRef.useLogger(false)
    app = moduleRef.createNestApplication()
    await app.init()
    await app.get(KuybiKeys).refresh()
  }

  const claims = { sub: 'u1', email: 'ann@example.com', sid: 's1', roles: ['reader'] }
  const sign = (
    payload: object = claims,
    { key = k1.privateKey, ...options }: jwt.SignOptions & { key?: KeyObject } = {}
  ) =>
    jwt.sign(payload, key, {
      algorithm: 'ES256',
      keyid: 'k1',
      issuer: 'kuybi',
      audience: 'kuybi',
      expiresIn: 60,
      ...options
    })
  const get = (path: string, token: string) =>
    request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`)

  it('recognizes a user from the token alone', async () => {
    await start()
    const { body } = await get('/me', sign()).expect(200)
    expect(body).toEqual({ id: 'u1', email: 'ann@example.com', roles: ['reader'] })
    expect(sessionTokens).toEqual([])
  })

  it('refuses every token that Kuybi did not issue for a session of this system', async () => {
    await start()
    // What an attacker can build from the published key: an HMAC with it as the secret
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const content = `${part({ alg: 'HS256', kid: 'k1' })}.${part({ ...claims, iss: 'kuybi', aud: 'kuybi' })}`
    const pem = k1.publicKey.export({ type: 'spki', format: 'pem' })
    const forged = `${content}.${createHmac('sha256', pem).update(content).digest('base64url')}`
    const bad: Record<string, string> = {
      'signed by another key': sign(claims, { key: k2.privateKey }),
      'signed with a shared secret': jwt.sign(claims, 'any-shared-secret', { keyid: 'k1' }),
      'the public key used as a secret': forged,
      'not signed': jwt.sign(claims, '', { algorithm: 'none', keyid: 'k1' }),
      'another issuer': sign(claims, { issuer: 'other' }),
      'another audience': sign(claims, { audience: 'other' }),
      expired: sign(claims, { expiresIn: -1 }),
      'without a session': sign({ ...claims, sid: undefined }),
      // What POST /oauth/token gives another service, and the same with one check passed
      'of a service': sign({}, { subject: 'service:orders', audience: 'kuybi:billing' }),
      'of a service, with the audience of people': sign({}, { subject: 'service:orders' }),
      'for a password change': sign({ ...claims, tempPasswordChange: true }),
      garbage: 'not-a-token'
    }
    const statuses: Record<string, number> = {}
    for (const [name, token] of Object.entries(bad))
      statuses[name] = (await get('/me', token)).status
    expect(statuses).toEqual(Object.fromEntries(Object.keys(bad).map(name => [name, 401])))
    await request(app.getHttpServer()).get('/me').expect(401)
  })

  it('answers 503, not 401, while it has no keys, and recovers by itself', async () => {
    keys = undefined
    await start()
    await get('/me', sign()).expect(503)
    expect(app.get(KuybiKeys).loaded).toBe(false)

    keys = [published(k1.publicKey, 'k1')]
    const now = Date.now()
    jest.spyOn(Date, 'now').mockImplementation(() => now + 6_000)
    await get('/me', sign()).expect(200)
  })

  it('answers 503 when Kuybi publishes no keys (shared sign-in is off)', async () => {
    keys = []
    await start()
    await get('/me', sign()).expect(503)
  })

  it('keeps recognizing users while Kuybi is down', async () => {
    await start()
    keys = undefined
    await app.get(KuybiKeys).refresh()
    await get('/me', sign()).expect(200)
  })

  it('learns a new key, but asks about unknown ones at most once a minute', async () => {
    await start()
    const before = keyRequests
    const now = Date.now()
    const clock = jest.spyOn(Date, 'now')

    for (const keyid of ['made-up-1', 'made-up-2', 'made-up-3']) {
      await get('/me', sign(claims, { keyid })).expect(401)
    }
    expect(keyRequests).toBe(before)

    clock.mockImplementation(() => now + 61_000)
    keys = [published(k1.publicKey, 'k1'), published(k2.publicKey, 'k2')]
    const fromK2 = sign(claims, { key: k2.privateKey, keyid: 'k2', expiresIn: 600 })
    const both = await Promise.all([get('/me', fromK2), get('/me', fromK2)])
    expect(both.map(res => res.status)).toEqual([200, 200])
    await get('/me', sign(claims, { keyid: 'made-up-4', expiresIn: 600 })).expect(401)
    expect(keyRequests).toBe(before + 1)
  })

  it('stops accepting a key that Kuybi removed', async () => {
    await start()
    const token = sign()
    await get('/me', token).expect(200)
    keys = [published(k2.publicKey, 'k2')]
    await app.get(KuybiKeys).refresh()
    await get('/me', token).expect(401)
  })

  it('ignores published keys it cannot use', async () => {
    keys = [null, { kty: 'RSA', kid: 'r' }, { kty: 'EC' }, published(k1.publicKey, 'k1')]
    await start()
    await get('/me', sign()).expect(200)
  })

  it('gives a role what the service lists for it, and an unlisted role nothing', async () => {
    await start()
    const as = (...roles: string[]) => get('/notes', sign({ ...claims, roles }))
    await as('reader').expect(200)
    await as('unlisted', 'reader').expect(200)
    await as('super-admin').expect(200)
    await as('unlisted').expect(403)
    // Names of things every object has
    await as('constructor', '__proto__').expect(403)
    await as().expect(403)
  })

  it('asks Kuybi about the session where the route requires a live one', async () => {
    await start()
    const token = sign()
    await get('/payment', token).expect(200)
    expect(sessionTokens).toEqual([`Bearer ${token}`])

    session = 401
    const ended = await get('/payment', token).expect(401)
    expect(ended.body.code).toBe('AUTH_SESSION_ENDED')

    for (session of [undefined, 500, 404]) await get('/payment', token).expect(503)
  })
})
