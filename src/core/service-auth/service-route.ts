import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  SetMetadata,
  UnauthorizedException,
  UseGuards
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Reflector } from '@nestjs/core'
import { AuthGuard } from '@nestjs/passport'
import { ApiBearerAuth } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { ErrorCode } from '@shared/errors'
import { Request } from 'express'

import { authenticated } from '@core/auth/jwt-auth.guard'
import { buildAbility, Grant, RequiredRule } from '@core/authorization'

import { SERVICE_TOKEN_STRATEGY } from './service-token.strategy'

/**
 * What each calling service may do here, by its name in Kuybi. One that is not listed may do
 * nothing. There are no conditions: a service has no records of its own to compare with.
 */
export type ServicePermissions<S extends string = string> = Record<
  string,
  Pick<Grant<S>, 'action' | 'subject'>[]
>

export const SERVICE_PERMISSIONS = Symbol('SERVICE_PERMISSIONS')
const SERVICE_RULE = Symbol('SERVICE_RULE')

/** Lets in other services that prove who they are and may do what the route needs */
@Injectable()
export class ServiceRouteGuard extends AuthGuard(SERVICE_TOKEN_STRATEGY) {
  private readonly logger = new Logger(ServiceRouteGuard.name)
  private readonly named: boolean

  constructor(
    config: ConfigService,
    private readonly reflector: Reflector,
    @Inject(SERVICE_PERMISSIONS) private readonly permissions: ServicePermissions
  ) {
    super()
    this.named = !!config.get<string>('signIn.serviceName')
    // Made only where @ServiceRoute is used
    if (!this.named) {
      this.logger.error('KUYBI_SERVICE_NAME is not set: every call from a service is refused')
    }
  }

  /** Not `user`: code that reads it expects the id of a person */
  getAuthenticateOptions() {
    return { property: 'callingService' }
  }

  handleRequest<T>(error: unknown, caller: T, info: unknown): T {
    return authenticated(error, caller, info)
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.named) {
      throw new UnauthorizedException({
        code: ErrorCode.AUTH_TOKEN_INVALID,
        message: 'This service does not accept calls from services'
      })
    }
    await super.canActivate(context)

    const { callingService = '' } = context.switchToHttp().getRequest<Request>()
    const rule = this.reflector.getAllAndOverride<RequiredRule>(SERVICE_RULE, [
      context.getHandler(),
      context.getClass()
    ])
    const grants = Object.hasOwn(this.permissions, callingService)
      ? this.permissions[callingService]
      : []
    if (!buildAbility(grants).can(rule.action, rule.subject)) {
      throw new ForbiddenException(
        `The service "${callingService}" may not ${rule.action} ${rule.subject}`
      )
    }
    return true
  }
}

/**
 * A route for other services, never for people: they need a token from Kuybi for this service,
 * and the permission in `servicePermissions`. It has no rate limit, because all calls of a
 * service come from one address. Do not combine it with JwtAuthGuard: nobody would get in.
 */
export const ServiceRoute = <S extends string>(rule: RequiredRule<S>) =>
  applyDecorators(
    SetMetadata(SERVICE_RULE, rule),
    UseGuards(ServiceRouteGuard),
    SkipThrottle(),
    ApiBearerAuth()
  )

/** The name of the service that calls a @ServiceRoute */
export const CallingService = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { callingService } = context.switchToHttp().getRequest<Request>()
  if (!callingService) throw new Error('@CallingService() works only on a @ServiceRoute()')
  return callingService
})
