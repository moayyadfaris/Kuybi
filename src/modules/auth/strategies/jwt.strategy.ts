import { Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PassportStrategy } from '@nestjs/passport'
import { ErrorCode } from '@shared/errors'
import { Request } from 'express'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'
import { ExtractJwt, Strategy } from 'passport-jwt'

import { UserRepository } from '@modules/users'

import { PASSWORD_CHANGE_TOKEN_SCOPE, PUBLISHED_KEY_ALGORITHM, TokenKeyring } from '@core/auth'

import { SessionRepository } from '../repositories/session.repository'
import { TokenBlacklistService } from '../services/token-blacklist.service'
import type { AccessTokenPayload } from '../types/jwt-payload'

/**
 * Authenticates every request with a bearer access token. Passport verifies the
 * signature and expiry; validate() then rejects tokens that were blacklisted (logout),
 * whose session has ended, or whose user is gone or inactive, and returns the user with
 * roles and permissions read fresh from the database: a permission change or account
 * deactivation applies to the next request, not when the token expires.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectPinoLogger(JwtStrategy.name)
    private readonly logger: PinoLogger,
    configService: ConfigService,
    keyring: TokenKeyring,
    private readonly tokenBlacklistService: TokenBlacklistService,
    private readonly userRepository: UserRepository,
    private readonly sessionRepository: SessionRepository
  ) {
    const secret = configService.getOrThrow<string>('auth.jwtSecret')
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['HS256', PUBLISHED_KEY_ALGORITHM],
      // Both kinds are accepted, so turning keys on (or off) signs nobody out
      secretOrKeyProvider: (_req, token: string, done) => {
        try {
          // jsonwebtoken takes a KeyObject; only passport-jwt's types do not say so
          done(null, keyring.verificationKeyFor(token, secret) as string)
        } catch (error) {
          done(error)
        }
      },
      passReqToCallback: true
    })
  }

  async validate(req: Request, payload: AccessTokenPayload) {
    // Extract the raw JWT token from the request
    const authHeader = req.headers.authorization
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null

    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_TOKEN_MISSING,
        message: 'Access token not found'
      })
    }

    // Check if token is blacklisted (user logged out)
    const isBlacklisted = await this.tokenBlacklistService.isTokenBlacklisted(token)
    if (isBlacklisted) {
      this.logger.warn(
        {
          userId: payload.sub,
          email: payload.email,
          action: 'blacklisted_token_attempt'
        },
        'Attempted use of blacklisted token'
      )
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_SESSION_ENDED,
        message: 'Token has been revoked'
      })
    }

    // The token dies with its session (logout, logout-all, admin password reset, refresh).
    // Only the temporary password-change token has no session; JwtAuthGuard limits its scope.
    if (payload.sid) {
      const usable = await this.sessionRepository.isUsableForAccess(payload.sid, payload.sub)
      if (!usable) {
        this.logger.warn(
          { userId: payload.sub, sessionId: payload.sid, action: 'revoked_session_token_attempt' },
          'Access token used after its session ended'
        )
        throw new UnauthorizedException({
          code: ErrorCode.AUTH_SESSION_ENDED,
          message: 'Session has ended'
        })
      }
      req.sessionId = payload.sid
    } else if (!payload.tempPasswordChange) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: 'Access token is not bound to a session'
      })
    }

    // Fresh read: a cache hit is a plain object (no isSuperAdmin() etc.) and could be stale
    const user = await this.userRepository.findById(payload.sub, { bypassCache: true })

    if (!user) {
      this.logger.warn(
        { userId: payload.sub, action: 'user_not_found_in_jwt_validation' },
        'User from JWT payload not found in database'
      )
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: 'User not found'
      })
    }

    if (!user.isActive) {
      this.logger.warn(
        { userId: user.id, action: 'inactive_user_token_attempt' },
        'Inactive user attempted to use token'
      )
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_ACCOUNT_INACTIVE,
        message: 'User account is inactive'
      })
    }

    // Issued before the password was reset (by email or by an admin): void
    if (credentialsOutdated(payload.cv, user.credentialsVersion)) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_SESSION_ENDED,
        message: 'The password was reset; sign in again'
      })
    }

    // Temp tokens issued for forced password change are restricted by JwtAuthGuard
    if (payload.tempPasswordChange) {
      ;(req as Request & { tokenScope?: string }).tokenScope = PASSWORD_CHANGE_TOKEN_SCOPE
    }

    return user
  }
}

/**
 * Whether a token issued under credentials version `tokenVersion` (the `cv` claim) is
 * void because the password was reset since. Exact, unlike comparing issue times: iat has
 * whole seconds, so a token issued earlier in the reset's second used to pass.
 */
export function credentialsOutdated(tokenVersion: number | undefined, current: number): boolean {
  return (tokenVersion ?? 0) !== current
}
