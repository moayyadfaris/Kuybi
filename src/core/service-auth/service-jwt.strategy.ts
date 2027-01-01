import { Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PassportStrategy } from '@nestjs/passport'
import { ErrorCode } from '@shared/errors'
import { Request } from 'express'
import { ExtractJwt, SecretOrKeyProvider, Strategy } from 'passport-jwt'

import { PUBLISHED_KEY_ALGORITHM, readHeader, tokenError } from '@core/auth/token-keyring'

import { KuybiKeys } from './kuybi-keys'
import { ServiceUser } from './service-user'

/**
 * JwtAuthGuard's strategy in a service: accepts an access token that Kuybi signed for this
 * system and that belongs to a session. It asks neither Kuybi nor a database, so a sign-out
 * is noticed when the token expires; see RequireLiveSession for actions that cannot wait.
 */
@Injectable()
export class ServiceJwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: ConfigService, keys: KuybiKeys) {
    super({
      ...kuybiTokenOptions(config, keys, config.getOrThrow<string>('signIn.audience')),
      passReqToCallback: true
    })
  }

  validate(req: Request, payload: Record<string, unknown>): ServiceUser {
    const { sub, email, sid, roles } = payload
    // A password-change token has no session, and opens nothing outside Kuybi
    if (typeof sub !== 'string' || typeof sid !== 'string' || payload.tempPasswordChange) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: 'Access token is not bound to a session'
      })
    }
    req.sessionId = sid
    return {
      id: sub,
      email: typeof email === 'string' ? email : '',
      roles: Array.isArray(roles) ? roles.filter(role => typeof role === 'string') : []
    }
  }
}

/** For a token that Kuybi signed with a published key, for this audience */
export function kuybiTokenOptions(config: ConfigService, keys: KuybiKeys, audience: string) {
  const secretOrKeyProvider: SecretOrKeyProvider = (_req, token: string, done) => {
    keyFor(token, keys).then(
      // jsonwebtoken takes a KeyObject; only passport-jwt's types do not say so
      key => done(null, key as unknown as string),
      (error: unknown) => done(error)
    )
  }
  return {
    jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
    // Only this one: a public key must never be usable as a shared secret
    algorithms: [PUBLISHED_KEY_ALGORITHM] as (typeof PUBLISHED_KEY_ALGORITHM)[],
    issuer: config.getOrThrow<string>('signIn.issuer'),
    audience,
    ignoreExpiration: false,
    secretOrKeyProvider
  }
}

async function keyFor(token: string, keys: KuybiKeys) {
  const { alg, kid } = readHeader(token)
  // Refused here, before asking Kuybi about the key
  if (alg !== PUBLISHED_KEY_ALGORITHM || typeof kid !== 'string') {
    throw tokenError('not signed with a published key')
  }
  return keys.find(kid)
}
