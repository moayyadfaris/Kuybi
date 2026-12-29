import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import type { StringValue } from 'ms'

import { liveRoles } from '@modules/acl/entities'
import { User } from '@modules/users/entities'

import { PUBLISHED_KEY_ALGORITHM, TokenKeyring } from '@core/auth'

import type { AccessTokenPayload } from '../types/jwt-payload'

/** Issues the JWT access tokens verified by JwtStrategy */
@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly keyring: TokenKeyring
  ) {}

  /**
   * Access tokens carry the session id (`sid`): JwtStrategy rejects them as soon as
   * that session is revoked, instead of when the token expires. `roles`, `iss` and `aud`
   * are for other services, which check the token with the published key.
   */
  async issueForSession(user: User, sessionId: string): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      role: user.getPrimaryRoleName(),
      roles: liveRoles(user).map(role => role.name),
      sid: sessionId,
      cv: user.credentialsVersion
    }
    const { signingKey } = this.keyring
    return this.jwtService.signAsync(payload, {
      expiresIn: this.configService.get<string>('auth.jwtAccessExpiresIn') as StringValue,
      issuer: this.configService.getOrThrow<string>('auth.jwtIssuer'),
      audience: this.configService.getOrThrow<string>('auth.jwtAudience'),
      ...(signingKey
        ? {
            algorithm: PUBLISHED_KEY_ALGORITHM,
            keyid: signingKey.kid,
            privateKey: signingKey.privateKey
          }
        : this.sharedSecret())
    })
  }

  /**
   * Temporary token for a forced password change: no session exists yet, it is valid
   * for 15 minutes and JwtAuthGuard only accepts it on @AllowPasswordChangeToken routes.
   * Always signed with JWT_SECRET, which no other service has, so none can accept it.
   */
  async issuePasswordChangeToken(user: User): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      role: user.getPrimaryRoleName(),
      tempPasswordChange: true,
      cv: user.credentialsVersion
    }
    return this.jwtService.signAsync(payload, { expiresIn: '15m', ...this.sharedSecret() })
  }

  private sharedSecret() {
    return {
      algorithm: 'HS256' as const,
      secret: this.configService.getOrThrow<string>('auth.jwtSecret')
    }
  }
}
