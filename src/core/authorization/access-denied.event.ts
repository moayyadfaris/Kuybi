import { clientIp, requestIdOf } from '@shared/utils/request.util'
import type { Request } from 'express'

import { DomainEvent } from '@core/events'

import type { Principal } from './ability'

/**
 * A guard refused a signed-in user for missing permissions (AbilityGuard, SuperAdminGuard,
 * RoleHierarchyGuard). The base records nothing itself: Kuybi's audit module listens.
 */
export class AccessDeniedEvent extends DomainEvent {
  static readonly eventName = 'acl.access.denied'

  constructor(
    readonly actor: { id: string; email?: string },
    /** What the route needs, e.g. "read Story" or "super-admin" */
    readonly required: string,
    readonly request: {
      method: string
      endpoint: string
      ipAddress?: string
      userAgent?: string
      requestId?: string
    }
  ) {
    super()
  }

  static fromRequest(req: Request, actor: Principal, required: string): AccessDeniedEvent {
    const header = (name: string) => req.headers?.[name] as string | undefined
    return new AccessDeniedEvent({ id: actor.id, email: actor.email }, required, {
      method: req.method,
      // The path only: a query string can carry tokens
      endpoint: (req.originalUrl || req.url).split('?')[0],
      ipAddress: clientIp(req),
      userAgent: header('user-agent'),
      requestId: requestIdOf(req)
    })
  }
}
