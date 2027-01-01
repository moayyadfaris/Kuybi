import { Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PassportStrategy } from '@nestjs/passport'
import { ErrorCode } from '@shared/errors'
import { callerOf, serviceAudience } from '@shared/utils/service-name'
import { Strategy } from 'passport-jwt'

import { KuybiKeys } from './kuybi-keys'
import { kuybiTokenOptions } from './service-jwt.strategy'

export const SERVICE_TOKEN_STRATEGY = 'service-token'

/**
 * ServiceRouteGuard's strategy: accepts a token that Kuybi gave another service for calling
 * this one (docs/adr/0015). Without a name of its own the service accepts none: the audience
 * is then one that Kuybi never issues.
 */
@Injectable()
export class ServiceTokenStrategy extends PassportStrategy(Strategy, SERVICE_TOKEN_STRATEGY) {
  constructor(config: ConfigService, keys: KuybiKeys) {
    const audience = serviceAudience(
      config.getOrThrow<string>('signIn.audience'),
      config.get<string>('signIn.serviceName') ?? ''
    )
    super(kuybiTokenOptions(config, keys, audience))
  }

  /** The name of the calling service */
  validate({ sub, sid }: Record<string, unknown>): string {
    const caller = callerOf(sub)
    // The audience already tells them apart; a session can only mean a person
    if (!caller || sid !== undefined) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: 'Not the token of a service'
      })
    }
    return caller
  }
}
