import { generateKeyPairSync, KeyObject } from 'crypto'
import jwt from 'jsonwebtoken'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { TokenKeyring } from '@core/auth/token-keyring'

const newKey = (kid: string, namedCurve = 'P-256') => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve })
  return {
    privateKey,
    publicKey,
    privateJwk: { ...privateKey.export({ format: 'jwk' }), kid },
    publicJwk: { ...publicKey.export({ format: 'jwk' }), kid }
  }
}

describe('TokenKeyring', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keyring-'))
  const file = join(dir, 'keys.json')
  const load = (content: unknown, activeKey?: string) => {
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
    return TokenKeyring.load({ file, activeKey })
  }
  const a = newKey('a')
  const b = newKey('b')

  afterAll(() => rmSync(dir, { recursive: true }))

  it('is empty without a file', () => {
    const keyring = TokenKeyring.load({})
    expect(keyring.signingKey).toBeNull()
    expect(keyring.jwks()).toEqual({ keys: [] })
  })

  it('signs with the active key and publishes only the public half of every key', () => {
    const keyring = load({ keys: [a.privateJwk, b.publicJwk] }, 'a')
    expect(keyring.signingKey?.kid).toBe('a')
    expect(keyring.jwks().keys).toEqual([
      { ...a.publicJwk, use: 'sig', alg: 'ES256' },
      { ...b.publicJwk, use: 'sig', alg: 'ES256' }
    ])
    expect(JSON.stringify(keyring.jwks())).not.toContain(a.privateJwk.d)
  })

  it('accepts keys before one is active', () => {
    const keyring = load({ keys: [a.privateJwk] })
    expect(keyring.signingKey).toBeNull()
    expect(keyring.jwks().keys).toHaveLength(1)
  })

  it.each([
    ['text that is not JSON', '{"d":"top-secret', /not valid JSON/],
    ['no list of keys', {}, /"keys"/],
    ['an empty list', { keys: [] }, /"keys"/],
    ['a key without an id', { keys: [{ ...a.privateJwk, kid: undefined }] }, /kid/],
    ['the same id twice', { keys: [a.privateJwk, a.publicJwk] }, /twice/],
    ['another curve', { keys: [newKey('p384', 'P-384').privateJwk] }, /P-256/],
    ['a shared secret', { keys: [{ kty: 'oct', k: 'c2VjcmV0', kid: 'x' }] }, /P-256/],
    ['a private half of another key', { keys: [{ ...a.privateJwk, d: b.privateJwk.d }] }, /"a"/]
  ])('refuses %s', (_name, content, message) => {
    expect(() => load(content)).toThrow(message)
    expect(() => load(content)).toThrow(file)
    // Startup errors are logged
    try {
      load(content)
    } catch (error) {
      expect(String(error)).not.toContain('top-secret')
      expect(String(error)).not.toContain(b.privateJwk.d)
    }
  })

  it('refuses an active key that it cannot sign with', () => {
    expect(() => load({ keys: [a.privateJwk] }, 'nope')).toThrow(/JWT_ACTIVE_KEY.*nope/)
    expect(() => load({ keys: [a.publicJwk] }, 'a')).toThrow(/private/)
    expect(() => TokenKeyring.load({ activeKey: 'a' })).toThrow(/JWT_KEYS_FILE/)
    expect(() => TokenKeyring.load({ file: join(dir, 'missing.json') })).toThrow(/missing\.json/)
  })

  it('loads the keys that keys:generate writes', () => {
    const generated = join(dir, 'new', 'keys.json')
    const generate = (target: string) =>
      execFileSync(process.execPath, ['scripts/generate-signing-key.js', target], {
        encoding: 'utf8',
        stdio: 'pipe'
      })
    const first = /Added key (\S+)/.exec(generate(generated))?.[1]
    const output = generate(generated)
    const second = /Added key (\S+)/.exec(output)?.[1]

    const keyring = TokenKeyring.load({ file: generated, activeKey: second })
    expect(keyring.jwks().keys.map(key => key.kid)).toEqual([first, second])
    expect(statSync(generated).mode & 0o777).toBe(0o600)
    for (const { d } of JSON.parse(readFileSync(generated, 'utf8')).keys) {
      expect(output).not.toContain(d)
    }

    const other = join(dir, 'other.json')
    writeFileSync(other, 'something else')
    expect(() => generate(other)).toThrow(/not a key file/)
    expect(readFileSync(other, 'utf8')).toBe('something else')
  })

  describe('choosing the key for a token', () => {
    const keyring = load({ keys: [a.privateJwk] }, 'a')
    const sign = (key: string | KeyObject, options: jwt.SignOptions) =>
      jwt.sign({ sub: '1' }, key, options)
    const verify = (token: string) => {
      const key = keyring.verificationKeyFor(token, 'the-secret')
      return jwt.verify(token, key, { algorithms: ['ES256', 'HS256'] })
    }

    it('accepts its own keys and the shared secret', () => {
      expect(verify(sign(a.privateKey, { algorithm: 'ES256', keyid: 'a' }))).toBeTruthy()
      expect(verify(sign('the-secret', { algorithm: 'HS256' }))).toBeTruthy()
    })

    it('refuses a token signed with the public key as if it were the secret', () => {
      const pem = a.publicKey.export({ type: 'spki', format: 'pem' }) as string
      expect(() => verify(sign(pem, { algorithm: 'HS256', keyid: 'a' }))).toThrow(
        'invalid signature'
      )
    })

    it('refuses another key under a known id, an unknown id, no id and no signature', () => {
      for (const token of [
        sign(b.privateKey, { algorithm: 'ES256', keyid: 'a' }),
        sign(b.privateKey, { algorithm: 'ES256', keyid: 'b' }),
        sign(a.privateKey, { algorithm: 'ES256' }),
        sign('', { algorithm: 'none' }),
        'garbage'
      ]) {
        // The name JwtAuthGuard answers AUTH_TOKEN_INVALID for
        expect(() => verify(token)).toThrow(expect.objectContaining({ name: 'JsonWebTokenError' }))
      }
    })
  })
})
