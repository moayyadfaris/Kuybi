import { Controller, HttpCode, HttpStatus, Inject, Optional, Post, Req, Res } from '@nestjs/common'
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse
} from '@nestjs/swagger'
import { minutes, SkipThrottle, ThrottlerStorage } from '@nestjs/throttler'
import { setResponseError } from '@shared/http/response-error'
import { SERVICE_TOKEN_PATH } from '@shared/utils/raw-paths'
import { clientIp } from '@shared/utils/request.util'
import { isServiceName } from '@shared/utils/service-name'
import { Request, Response } from 'express'

import { AuditService } from '@modules/audit'
import { AuditAction, AuditStatus } from '@modules/audit/entities'

import {
  OAuthError,
  SERVICE_TOKEN_SECONDS,
  ServiceTokenService
} from '../services/service-token.service'

/** Wrong secrets a minute: for one name from one address, and for one address in all */
const MAX_FAILURES = 10
const MAX_FAILURES_OF_ADDRESS = 60
const FAILURE_WINDOW_MS = minutes(1)

const OAUTH_ERROR = {
  type: 'object',
  required: ['error', 'error_description'],
  properties: {
    error: { type: 'string', example: 'invalid_client' },
    error_description: { type: 'string' }
  }
}

/**
 * The client credentials grant of OAuth 2.0 (RFC 6749, section 4.4). Path, form body and
 * answers are the standard's, so that OAuth libraries in any language work.
 */
@ApiTags('auth')
@Controller()
export class ServiceTokenController {
  constructor(
    private readonly tokens: ServiceTokenService,
    private readonly audit: AuditService,
    @Optional() @Inject(ThrottlerStorage) private readonly counters?: ThrottlerStorage
  ) {}

  @Post(SERVICE_TOKEN_PATH)
  @HttpCode(HttpStatus.OK)
  // All copies of all services may share one address; wrong secrets are limited below
  @SkipThrottle()
  @ApiOperation({
    summary: 'Get a token for calling another service',
    description:
      'OAuth 2.0 client credentials. Name and secret go in the form, or in HTTP Basic. ' +
      'The token works at the one service in `audience`, for 10 minutes. Needs shared sign-in.'
  })
  @ApiConsumes('application/x-www-form-urlencoded')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['grant_type', 'audience'],
      properties: {
        grant_type: { type: 'string', enum: ['client_credentials'] },
        client_id: { type: 'string', example: 'orders' },
        client_secret: { type: 'string' },
        audience: { type: 'string', example: 'billing' }
      }
    }
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['access_token', 'token_type', 'expires_in'],
      properties: {
        access_token: { type: 'string' },
        token_type: { type: 'string', enum: ['Bearer'] },
        expires_in: { type: 'integer', example: SERVICE_TOKEN_SECONDS }
      }
    }
  })
  @ApiBadRequestResponse({ description: 'Wrong grant_type or audience', schema: OAUTH_ERROR })
  @ApiUnauthorizedResponse({
    description: 'Unknown or stopped service, or a wrong secret',
    schema: OAUTH_ERROR
  })
  @ApiTooManyRequestsResponse({ description: 'Too many wrong secrets', schema: OAUTH_ERROR })
  @ApiServiceUnavailableResponse({ description: 'Shared sign-in is off', schema: OAUTH_ERROR })
  async issue(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store')
    const body = (req.body ?? {}) as Record<string, unknown>
    const { name, secret } = basicCredentials(req) ?? {
      name: body.client_id,
      secret: body.client_secret
    }
    try {
      const token = await this.tokens.issue({
        grantType: body.grant_type,
        name,
        secret,
        audience: body.audience
      })
      return { access_token: token, token_type: 'Bearer', expires_in: SERVICE_TOKEN_SECONDS }
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error
      if (error.code === 'invalid_client') return this.refuse(req, res, name, error)
      res.status(error.code === 'temporarily_unavailable' ? 503 : 400)
      return answer(res, error)
    }
  }

  /**
   * Counted by address and name. A right secret is checked first and never refused here, so
   * nobody can lock a service out, not even an old copy of it at the same address.
   */
  private async refuse(req: Request, res: Response, typed: unknown, error: OAuthError) {
    // Anything that is not a name might be a secret in the wrong field
    const name = isServiceName(typed) ? typed : undefined
    const address = clientIp(req) ?? 'unknown'
    const waitSeconds =
      (await this.countFailure(`${address}:${name ?? ''}`, MAX_FAILURES)) ||
      (await this.countFailure(address, MAX_FAILURES_OF_ADDRESS))
    if (waitSeconds) {
      res.status(429).setHeader('Retry-After', waitSeconds)
      return answer(res, error)
    }
    await this.audit.logAction(this.audit.createContextFromRequest(req), {
      action: AuditAction.LOGIN,
      status: AuditStatus.FAILURE,
      entityType: 'ServiceAccount',
      entityId: name,
      description: 'Service token refused: unknown or stopped service, or a wrong secret',
      tags: ['authentication', 'security']
    })
    res.status(401).setHeader('WWW-Authenticate', 'Basic realm="Kuybi services"')
    return answer(res, error)
  }

  /** Seconds to wait if there were too many; 0 if not */
  private async countFailure(key: string, limit: number): Promise<number> {
    const counted = await this.counters?.increment(
      key,
      FAILURE_WINDOW_MS,
      limit,
      FAILURE_WINDOW_MS,
      'service-token-failures'
    )
    return counted?.isBlocked ? Math.max(counted.timeToBlockExpire, 1) : 0
  }
}

/** The standard's form of an error, instead of problem details; the request log says it too */
function answer(res: Response, { code, message }: OAuthError) {
  setResponseError(res, { code, message })
  return { error: code, error_description: message }
}

/** RFC 6749 section 2.3.1: both parts are form-encoded before they are joined */
function basicCredentials({ headers }: Request): { name: string; secret: string } | undefined {
  const encoded = /^Basic ([\w+/=]+)$/i.exec(headers.authorization ?? '')?.[1]
  if (!encoded) return undefined
  const text = Buffer.from(encoded, 'base64').toString()
  const colon = text.indexOf(':')
  if (colon < 0) return { name: '', secret: '' }
  const [name, secret] = new URLSearchParams(
    `name=${text.slice(0, colon)}&secret=${text.slice(colon + 1)}`
  ).values()
  return { name, secret }
}
