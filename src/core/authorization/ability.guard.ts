import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Request } from 'express'

import { EventBus } from '@core/events'

import { AbilitySource, Principal } from './ability'
import { AccessDeniedEvent } from './access-denied.event'
import { CHECK_ABILITY, RequiredRule } from './check-ability.decorator'

/**
 * Route-level permission check: the user needs any one of the @CheckAbility rules
 * (handler or class) against the subject type. Per-record conditions (own story, own
 * attachment...) are checked by the feature's access policy, not here: with a type, CASL
 * answers "may do this to some record".
 *
 * Fails closed: a route behind this guard without @CheckAbility is refused, so a missing
 * decorator cannot open a route to every signed-in user. A refusal for missing permissions
 * is published (AccessDeniedEvent) for the audit trail.
 */
@Injectable()
export class AbilityGuard implements CanActivate {
  private readonly logger = new Logger(AbilityGuard.name)

  constructor(
    private readonly reflector: Reflector,
    private readonly abilities: AbilitySource,
    private readonly eventBus: EventBus
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.getAllAndOverride<RequiredRule[]>(CHECK_ABILITY, [
      context.getHandler(),
      context.getClass()
    ])
    if (!rules || rules.length === 0) {
      this.logger.error(
        `${context.getClass().name}.${context.getHandler().name} uses AbilityGuard without @CheckAbility`
      )
      throw new ForbiddenException('Access denied')
    }

    const req = context.switchToHttp().getRequest<Request & { user?: Principal }>()
    const user = req.user
    if (!user) {
      throw new UnauthorizedException('Authentication required')
    }

    if (!this.abilities.allowsAny(user, rules)) {
      const required = rules.map(r => `${r.action} ${r.subject}`).join(' OR ')
      await this.eventBus.publish(AccessDeniedEvent.fromRequest(req, user, required))
      throw new ForbiddenException(`Insufficient permissions. Required: ${required}`)
    }
    return true
  }
}
