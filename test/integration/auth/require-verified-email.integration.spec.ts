/** REQUIRE_VERIFIED_EMAIL over HTTP: from sign-up to sign-in, and for people already signed in */
import { ConfigService } from '@nestjs/config'

import { User } from '@modules/users/entities/user.entity'

import { createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'
import { resetDatabase } from '../../helpers/reset-database'

const TABLES = [
  'outbox_messages',
  'email_verifications',
  'sessions',
  'user_roles',
  'role_permissions',
  'users',
  'roles',
  'permissions'
]
const PASSWORD = 'Strong@Pass123'

describe('With REQUIRE_VERIFIED_EMAIL', () => {
  let t: HttpTestApp

  const post = (path: string, body: object) => t.http().post(`/api/v1/auth/${path}`).send(body)
  const register = (email: string) =>
    post('register', { email, password: PASSWORD, firstName: 'Anna', lastName: 'Bell' }).expect(201)
  const login = (email: string, password = PASSWORD) => post('login', { email, password })
  const emailedToken = async (email: string) => {
    const [message] = await t.dataSource.query(
      `SELECT payload FROM outbox_messages WHERE payload->>'to' = $1
        ORDER BY "createdAt" DESC LIMIT 1`,
      [email]
    )
    return new URL(message.payload.verificationLink).searchParams.get('token')
  }

  beforeAll(async () => {
    t = await createHttpTestApp([], {
      resetTables: TABLES,
      auth: { requireVerifiedEmail: true }
    })
  })

  afterAll(async () => {
    await resetDatabase(t.dataSource, TABLES)
    await t.close()
  })

  it('lets a person in only after they opened the link, also one they asked for again', async () => {
    const email = 'new@verified.test'
    await register(email)

    const refused = await login(email).expect(403)
    expect(refused.body.code).toBe('AUTH_EMAIL_NOT_VERIFIED')
    expect(JSON.stringify(refused.body)).not.toContain('oken":')
    await login(email, 'Wrong@Pass123').expect(401)

    await post('resend-verification', { email }).expect(201)
    await post('verify-email', { token: await emailedToken(email) }).expect(201)
    const { body } = await login(email).expect(201)
    expect(body.data.accessToken).toBeTruthy()
  })

  it('lets in an account that an admin marked verified', async () => {
    const email = 'vouched@verified.test'
    await register(email)
    await t.dataSource.getRepository(User).update({ email }, { isVerified: true })
    await login(email).expect(201)
  })

  it('ends a session from before the setting at its next refresh', async () => {
    const email = 'earlier@verified.test'
    await register(email)
    const config = t.app.get(ConfigService)
    config.set('auth.requireVerifiedEmail', false)
    const { body } = await login(email).expect(201)
    config.set('auth.requireVerifiedEmail', true)

    const { refreshToken } = body.data
    const refused = await post('refresh', { refreshToken }).expect(401)
    expect(refused.body.code).toBe('AUTH_REFRESH_TOKEN_INVALID')
    const [session] = await t.dataSource.query(
      `SELECT s.* FROM sessions s JOIN users u ON u.id = s."userId" WHERE u.email = $1`,
      [email]
    )
    expect(session.isActive).toBe(false)
  })
})
