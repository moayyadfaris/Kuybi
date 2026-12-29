import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { ErrorCode } from '@shared/errors'
import { errorMessage } from '@shared/utils/error.util'
import { Request } from 'express'

import { JwtAuthGuard } from '@core/auth'

const TIMEOUT_MS = 3_000

/**
 * Asks Kuybi whether the session behind the token is still valid. Without a clear answer
 * the request is refused with 503: the route asked for certainty.
 */
@Injectable()
export class LiveSessionGuard implements CanActivate {
  private readonly logger = new Logger(LiveSessionGuard.name)
  private readonly address: string

  constructor(config: ConfigService) {
    this.address = `${config.getOrThrow<string>('signIn.url')}/api/v1/auth/session/check`
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { authorization = '' } = context.switchToHttp().getRequest<Request>().headers
    const status = await this.ask(authorization)
    if (status === 204) return true
    if (status === 401 || status === 403) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_SESSION_ENDED,
        message: 'The session has ended'
      })
    }
    throw new ServiceUnavailableException('The session cannot be checked now')
  }

  private async ask(authorization: string): Promise<number | undefined> {
    try {
      const { status } = await fetch(this.address, {
        headers: { authorization },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error'
      })
      if (status >= 400 && status !== 401) this.logger.warn(`Session check: HTTP ${status}`)
      return status
    } catch (error) {
      this.logger.warn(`Session check failed: ${errorMessage(error)}`)
      return undefined
    }
  }
}

/**
 * For actions that must not run on a session that just ended, such as a payment. Costs one
 * call to Kuybi per request, and works only while Kuybi does. Includes JwtAuthGuard.
 */
export const RequireLiveSession = () => applyDecorators(UseGuards(JwtAuthGuard, LiveSessionGuard))
