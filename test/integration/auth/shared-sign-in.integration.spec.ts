/**
 * Shared sign-in: another service can check Kuybi's access tokens with the published
 * public key alone, cannot create one, and turning keys on signs nobody out.
 */
import { createPublicKey, generateKeyPairSync, JsonWebKey } from 'crypto'
import jwt from 'jsonwebtoken'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Role, UserRole } from '@modules/acl/entities'
import { User } from '@modules/users/entities/user.entity'

import { Actor, createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'
import { resetDatabase } from '../../helpers/reset-database'
import { testConfig } from '../../test.config'

const TABLES = ['sessions', 'user_roles', 'role_permissions', 'users', 'roles', 'permissions']
const JWKS = '/.well-known/jwks.json'
const CHECK = '/api/v1/auth/session/check'
const PASSWORD = 'Password123!'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })

describe('Shared sign-in', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shared-sign-in-'))
  let t: HttpTestApp
  let member: Actor

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
  const check = (token: string) => t.http().get(CHECK).set(bearer(token))
  const signIn = async (email = member.user.email) =>
    (await t.http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(201)).body
      .data

  /** What another service does: only the published key, never Kuybi's secret or database */
  const checkElsewhere = async (token: string): Promise<jwt.JwtPayload> => {
    const { body } = await t.http().get(JWKS).expect(200)
    const kid = jwt.decode(token, { complete: true })?.header.kid
    const jwk = body.keys.find((key: { kid: string }) => key.kid === kid)
    if (!jwk) throw new Error('unknown key')
    return jwt.verify(token, createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' }), {
      algorithms: ['ES256'],
      issuer: 'kuybi',
      audience: 'kuybi'
    }) as jwt.JwtPayload
  }

  beforeAll(async () => {
    const file = join(dir, 'keys.json')
    const jwk = { ...privateKey.export({ format: 'jwk' }), kid: 'k1' }
    writeFileSync(file, JSON.stringify({ keys: [jwk] }))
    t = await createHttpTestApp([], {
      resetTables: TABLES,
      auth: { jwtKeysFile: file, jwtActiveKey: 'k1' }
    })
    member = await t.signUp('member@shared-sign-in.test', 'user')
  })

  afterAll(async () => {
    await resetDatabase(t.dataSource, TABLES)
    await t.close()
    rmSync(dir, { recursive: true })
  })

  it('publishes the public key only, as a plain cacheable document', async () => {
    const res = await t.http().get(JWKS).expect(200)
    expect(res.headers['cache-control']).toBe('public, max-age=300')
    expect(res.body).toEqual({
      keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'ES256' }]
    })
  })

  it('issues a token that works here and that another service can check', async () => {
    const { accessToken, sessionId } = await signIn()
    await check(accessToken).expect(204)
    expect(await checkElsewhere(accessToken)).toMatchObject({
      sub: member.user.id,
      email: member.user.email,
      role: 'user',
      roles: ['user'],
      sid: sessionId
    })
  })

  it('lists every role in force, and no other', async () => {
    const extra = await t.signUp('extra@shared-sign-in.test', 'user')
    const assign = (role: Role, values: Partial<UserRole> = {}) =>
      t.dataSource
        .getRepository(UserRole)
        .save({ userId: extra.user.id, roleId: role.id, isActive: true, ...values })
    await assign(t.roles.moderator)
    await assign(t.roles.admin, { expiresAt: new Date(Date.now() - 60_000) })
    await assign(t.roles.guest, { isActive: false })
    await t.cache.reset()

    const claims = await checkElsewhere((await signIn(extra.user.email)).accessToken)
    expect([...claims.roles].sort()).toEqual(['moderator', 'user'])
  })

  it('gives a refreshed session a token of the same kind', async () => {
    const { refreshToken } = await signIn()
    const res = await t.http().post('/api/v1/auth/refresh').send({ refreshToken }).expect(201)
    expect(await checkElsewhere(res.body.data.accessToken)).toMatchObject({ roles: ['user'] })
  })

  it('still accepts a token issued before keys were turned on', async () => {
    const { sessionId } = await signIn()
    const before = jwt.sign(
      { sub: member.user.id, email: member.user.email, role: 'user', sid: sessionId, cv: 0 },
      testConfig.auth.jwtSecret,
      { expiresIn: '10m' }
    )
    await check(before).expect(204)
  })

  it('refuses tokens that somebody else made', async () => {
    const { sessionId } = await signIn()
    const claims = { sub: member.user.id, sid: sessionId, cv: 0 }
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
    const pem = publicKey.export({ type: 'spki', format: 'pem' }) as string

    for (const forged of [
      jwt.sign(claims, other, { algorithm: 'ES256', keyid: 'k1' }),
      jwt.sign(claims, other, { algorithm: 'ES256', keyid: 'k2' }),
      jwt.sign(claims, pem, { algorithm: 'HS256', keyid: 'k1' }),
      jwt.sign(claims, '', { algorithm: 'none' })
    ]) {
      const res = await check(forged).expect(401)
      expect(res.body.code).toBe('AUTH_TOKEN_INVALID')
    }
  })

  it('tells a service at once that a session ended', async () => {
    const { accessToken, refreshToken } = await signIn()
    await t
      .http()
      .post('/api/v1/auth/logout')
      .set(bearer(accessToken))
      .send({ refreshToken })
      .expect(201)
    const res = await check(accessToken).expect(401)
    expect(res.body.code).toBe('AUTH_SESSION_ENDED')
    await t.http().get(CHECK).expect(401)
  })

  it('gives no service a password-change token it could accept', async () => {
    const forced = await t.signUp('forced@shared-sign-in.test', 'user')
    await t.dataSource.getRepository(User).update(forced.user.id, { forcePasswordChange: true })
    await t.cache.reset()

    const { tempAccessToken } = await signIn(forced.user.email)
    await expect(checkElsewhere(tempAccessToken)).rejects.toThrow('unknown key')
    expect(jwt.decode(tempAccessToken)).not.toHaveProperty('aud')
    await check(tempAccessToken).expect(403)
  })

  it('is off without keys: no key published, tokens signed with the secret', async () => {
    const plain = await createHttpTestApp([])
    try {
      expect((await plain.http().get(JWKS).expect(200)).body).toEqual({ keys: [] })
      const { auth } = await plain.signUp('plain@shared-sign-in.test', 'user')
      const token = auth.Authorization.slice('Bearer '.length)
      expect(jwt.verify(token, testConfig.auth.jwtSecret, { algorithms: ['HS256'] })).toBeTruthy()
      await plain.http().get(CHECK).set(auth).expect(204)
    } finally {
      await plain.close()
    }
  })
})
