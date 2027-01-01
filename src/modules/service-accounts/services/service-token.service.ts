import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import { errorMessage } from '@shared/utils/error.util'
import { isServiceName, serviceAudience, serviceSubject } from '@shared/utils/service-name'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'

import { PUBLISHED_KEY_ALGORITHM, TokenKeyring } from '@core/auth'
import { verifyTokenSecret } from '@core/security'

import { ServiceAccountRepository } from '../repositories/service-account.repository'

import { ServiceTokenMetrics } from './service-token-metrics.service'

/** How long a stopped service can still be recognized by others */
export const SERVICE_TOKEN_SECONDS = 600

/** Codes of RFC 6749 (section 5.2), and RFC 8707 for the audience */
type OAuthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_target'
  | 'unsupported_grant_type'
  | 'temporarily_unavailable'

export class OAuthError extends Error {
  constructor(
    readonly code: OAuthErrorCode,
    message: string
  ) {
    super(message)
  }
}

export interface ServiceTokenRequest {
  grantType?: unknown
  name?: unknown
  secret?: unknown
  audience?: unknown
}

/**
 * Exchanges a service's secret for a token that names the service and the one service it may
 * be used at (docs/adr/0015). It has no session, no roles and its own audience, so nothing
 * that accepts a person's token accepts it.
 */
@Injectable()
export class ServiceTokenService {
  constructor(
    private readonly accounts: ServiceAccountRepository,
    private readonly keyring: TokenKeyring,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly metrics: ServiceTokenMetrics,
    @InjectPinoLogger(ServiceTokenService.name) private readonly logger: PinoLogger
  ) {}

  async issue({ grantType, name, secret, audience }: ServiceTokenRequest): Promise<string> {
    if (grantType !== 'client_credentials') {
      throw new OAuthError('unsupported_grant_type', 'grant_type must be client_credentials')
    }
    await this.authenticate(name, secret)
    if (!isServiceName(audience)) {
      throw new OAuthError('invalid_target', 'audience must be the name of the service to call')
    }

    const { signingKey } = this.keyring
    if (!signingKey) {
      throw new OAuthError(
        'temporarily_unavailable',
        'Shared sign-in is off: set JWT_KEYS_FILE and JWT_ACTIVE_KEY'
      )
    }
    const token = await this.jwt.signAsync(
      {},
      {
        privateKey: signingKey.privateKey,
        algorithm: PUBLISHED_KEY_ALGORITHM,
        keyid: signingKey.kid,
        expiresIn: SERVICE_TOKEN_SECONDS,
        issuer: this.config.getOrThrow<string>('auth.jwtIssuer'),
        subject: serviceSubject(name as string),
        audience: serviceAudience(this.config.getOrThrow<string>('auth.jwtAudience'), audience)
      }
    )
    this.metrics.countIssued(name as string)
    this.logger.info({ service: name, audience }, 'Service token issued')
    return token
  }

  /** The same answer for an unknown name, a stopped account and a wrong secret */
  private async authenticate(name: unknown, secret: unknown): Promise<void> {
    if (isServiceName(name) && typeof secret === 'string') {
      for (const { id, hash } of await this.accounts.activeSecrets(name)) {
        if (await verifyTokenSecret(secret, hash)) return this.markUsed(id)
      }
    }
    throw new OAuthError('invalid_client', 'Unknown service, or wrong secret')
  }

  /** Only information for people: it must not cost a service its token */
  private async markUsed(secretId: string): Promise<void> {
    try {
      await this.accounts.markUsed(secretId)
    } catch (error) {
      this.logger.warn({ error: errorMessage(error) }, 'Could not record the use of a secret')
    }
  }
}
