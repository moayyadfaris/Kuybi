import { createPrivateKey, createPublicKey, JsonWebKey, KeyObject, sign, verify } from 'crypto'
import { readFileSync } from 'node:fs'

/** The only algorithm accepted for a published key */
export const PUBLISHED_KEY_ALGORITHM = 'ES256'

/** A published key: what another service needs to check a token, never the private half (`d`) */
export interface PublicJwk {
  kid: string
  kty: 'EC'
  crv: 'P-256'
  x: string
  y: string
  use: 'sig'
  alg: typeof PUBLISHED_KEY_ALGORITHM
}

interface TokenKey {
  jwk: PublicJwk
  publicKey: KeyObject
  /** Absent for a key that only checks tokens (a retired one, or another issuer's) */
  privateKey?: KeyObject
}

/**
 * The keys of shared sign-in (docs/adr/0013): access tokens signed with a private key here
 * can be checked by other services with the published public key, and created by none.
 *
 * Loaded once at startup from a JWK set, `{ "keys": [...] }`, that `npm run keys:generate`
 * writes. Without a file the keyring is empty and tokens are signed with JWT_SECRET. A file
 * that cannot be used stops the startup; the messages never contain its content.
 */
export class TokenKeyring {
  private constructor(
    private readonly keys: ReadonlyMap<string, TokenKey>,
    /** The key new tokens are signed with; null: JWT_SECRET */
    readonly signingKey: { kid: string; privateKey: KeyObject } | null
  ) {}

  static load({ file, activeKey }: { file?: string; activeKey?: string }): TokenKeyring {
    if (!file) {
      if (activeKey) throw new Error('JWT_ACTIVE_KEY is set but JWT_KEYS_FILE is not')
      return new TokenKeyring(new Map(), null)
    }

    const keys = readKeys(file)
    if (!activeKey) return new TokenKeyring(keys, null)

    const active = keys.get(activeKey)
    if (!active) throw new Error(`JWT_ACTIVE_KEY: no key "${activeKey}" in ${file}`)
    if (!active.privateKey) {
      throw new Error(`JWT_ACTIVE_KEY: key "${activeKey}" in ${file} has no private half (d)`)
    }
    return new TokenKeyring(keys, { kid: activeKey, privateKey: active.privateKey })
  }

  /** The public half of every key, active or not (RFC 7517) */
  jwks(): { keys: PublicJwk[] } {
    return { keys: [...this.keys.values()].map(key => key.jwk) }
  }

  /**
   * The one key that may verify this token, chosen by the algorithm its header names: the
   * shared secret for HS256, a published key for ES256. A public key is thus never used as
   * an HMAC secret, which would let anyone who can read it sign tokens.
   */
  verificationKeyFor(token: string, secret: string): KeyObject | string {
    const { alg, kid } = readHeader(token)
    if (alg === 'HS256') return secret
    const key = alg === PUBLISHED_KEY_ALGORITHM && kid ? this.keys.get(kid) : undefined
    if (!key) throw tokenError('no key for this token')
    return key.publicKey
  }
}

function readKeys(file: string): Map<string, TokenKey> {
  const fail = (reason: string) => new Error(`JWT_KEYS_FILE ${file}: ${reason}`)

  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    throw fail(`cannot be read (${(error as NodeJS.ErrnoException).code ?? 'unknown error'})`)
  }

  let entries: unknown
  try {
    entries = (JSON.parse(text) as { keys?: unknown } | null)?.keys
  } catch {
    // The parser's message quotes the text, which holds private keys
    throw fail('not valid JSON')
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw fail('must contain a non-empty "keys" list')
  }

  const keys = new Map<string, TokenKey>()
  for (const entry of entries as (JsonWebKey | null)[]) {
    const kid = entry?.kid
    if (!entry || typeof kid !== 'string' || !kid) throw fail('every key needs an id (kid)')
    if (keys.has(kid)) throw fail(`key "${kid}" is listed twice`)
    if (entry.kty !== 'EC' || entry.crv !== 'P-256')
      throw fail(`key "${kid}" is not an EC P-256 key`)
    const key = readKey(kid, entry)
    if (!key) throw fail(`key "${kid}" is damaged`)
    keys.set(kid, key)
  }
  return keys
}

/** Null when the numbers are not a key, or the private half belongs to another one */
function readKey(kid: string, { x, y, d }: JsonWebKey): TokenKey | null {
  if (!x || !y) return null
  const publicJwk = { kty: 'EC', crv: 'P-256', x, y } as const
  try {
    const publicKey = createPublicKey({ key: publicJwk, format: 'jwk' })
    const jwk: PublicJwk = { ...publicJwk, kid, use: 'sig', alg: PUBLISHED_KEY_ALGORITHM }
    if (!d) return { jwk, publicKey }

    const privateKey = createPrivateKey({ key: { ...publicJwk, d }, format: 'jwk' })
    // Otherwise every token would be refused, by us and by every service
    const probe = Buffer.from(kid)
    const matches = verify('sha256', probe, publicKey, sign('sha256', probe, privateKey))
    return matches ? { jwk, publicKey, privateKey } : null
  } catch {
    return null
  }
}

/**
 * The public key of a published JWK, for checking another issuer's tokens. Null for
 * anything but a P-256 key: a set may hold keys for other uses.
 */
export function readPublicKey(jwk: JsonWebKey | null): { kid: string; key: KeyObject } | null {
  if (typeof jwk?.kid !== 'string' || jwk.kty !== 'EC' || jwk.crv !== 'P-256') return null
  const key = readKey(jwk.kid, { x: jwk.x, y: jwk.y })
  return key && { kid: jwk.kid, key: key.publicKey }
}

export function readHeader(token: string): { alg?: string; kid?: string } {
  try {
    const header: unknown = JSON.parse(
      Buffer.from(token.split('.')[0] ?? '', 'base64url').toString()
    )
    if (header && typeof header === 'object') return header
  } catch {
    // Not a JWT: refused below
  }
  throw tokenError('jwt malformed')
}

/** Named as the JWT library names its own, so JwtAuthGuard answers AUTH_TOKEN_INVALID */
export function tokenError(message: string): Error {
  const error = new Error(message)
  error.name = 'JsonWebTokenError'
  return error
}
