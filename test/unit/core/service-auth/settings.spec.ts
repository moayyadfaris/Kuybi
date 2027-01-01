import { ServiceEnvironment, signInSettings, validateService } from '@core/service-auth'

const local = { NODE_ENV: 'test', CORS_ORIGIN: '*', KUYBI_URL: 'http://localhost:4040' }
const deployed = {
  NODE_ENV: 'production',
  CORS_ORIGIN: 'https://app.example.com',
  DB_PASSWORD: 'kR7wq2LmZ9xT4vB8nC5j',
  DB_HOST: 'localhost',
  REDIS_HOST: 'localhost',
  KUYBI_URL: 'https://api.example.com'
}
const check = (config: Record<string, unknown>) => () => validateService(ServiceEnvironment, config)

describe('validateService', () => {
  it('needs the address of Kuybi', () => {
    expect(check(local)).not.toThrow()
    expect(check({ ...local, KUYBI_URL: undefined })).toThrow(/KUYBI_URL/)
    expect(check({ ...local, KUYBI_URL: 'localhost:4040' })).toThrow(/KUYBI_URL/)
  })

  it('checks the name of the service, which may be left out', () => {
    expect(check({ ...local, KUYBI_SERVICE_NAME: 'call-center' })).not.toThrow()
    expect(check({ ...local, KUYBI_SERVICE_NAME: '' })).not.toThrow()
    expect(check({ ...local, KUYBI_SERVICE_NAME: 'Call Center' })).toThrow(/KUYBI_SERVICE_NAME/)
  })

  it('checks the form of the secret, without repeating it', () => {
    const secret = `kuybi_svc_${'a-_9'.repeat(10)}xyz`
    expect(check({ ...local, KUYBI_SERVICE_SECRET: secret })).not.toThrow()
    expect(check({ ...local, KUYBI_SERVICE_SECRET: '' })).not.toThrow()
    const cut = check({ ...local, KUYBI_SERVICE_SECRET: secret.slice(0, -1) })
    expect(cut).toThrow(/KUYBI_SERVICE_SECRET/)
    expect(cut).not.toThrow(/kuybi_svc_a/)
  })

  it('allows plain http in development, and elsewhere only if chosen', () => {
    const before = { ...process.env }
    const allowed = (env: string | undefined, choice: string) => {
      Object.assign(process.env, { NODE_ENV: env, KUYBI_ALLOW_HTTP: choice })
      if (!env) delete process.env.NODE_ENV
      return signInSettings().allowHttp
    }
    try {
      expect([allowed('development', ''), allowed(undefined, '')]).toEqual([true, true])
      expect([allowed('production', ''), allowed('staging', 'false')]).toEqual([false, false])
      expect(allowed('production', 'true')).toBe(true)
    } finally {
      process.env = before
    }
  })

  it('refuses plain http to Kuybi outside development, unless chosen', () => {
    const http = { ...deployed, KUYBI_URL: 'http://kuybi:4040' }
    expect(check(deployed)).not.toThrow()
    expect(check(http)).toThrow(/https/)
    expect(check({ ...http, KUYBI_ALLOW_HTTP: 'true' })).not.toThrow()
  })

  it('does not ask for the secrets that only Kuybi needs, but for its own', () => {
    expect(check({ ...deployed, DB_PASSWORD: undefined })).toThrow(/DB_PASSWORD/)
  })
})
