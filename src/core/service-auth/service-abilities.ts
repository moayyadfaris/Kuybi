import { Inject, Injectable } from '@nestjs/common'

import {
  Ability,
  AbilitySource,
  Action,
  ALL_SUBJECTS,
  buildAbility,
  Grant,
  RequiredRule,
  SUPER_ADMIN_ROLE
} from '@core/authorization'

import { ServiceUser } from './service-user'

/** What each of Kuybi's roles may do in this service; a role not listed may do nothing */
export type RolePermissions<S extends string = string> = Record<string, Grant<S>[]>

export const ROLE_PERMISSIONS = Symbol('ROLE_PERMISSIONS')

/** Abilities from the roles in the token and the permissions in the service's code */
@Injectable()
export class ServiceAbilities extends AbilitySource {
  constructor(@Inject(ROLE_PERMISSIONS) private readonly permissions: RolePermissions) {
    super()
  }

  createForUser(user: ServiceUser): Ability {
    if (user.roles.includes(SUPER_ADMIN_ROLE)) {
      return buildAbility([{ action: Action.Manage, subject: ALL_SUBJECTS }])
    }
    const grants = user.roles.flatMap(role =>
      Object.hasOwn(this.permissions, role) ? this.permissions[role] : []
    )
    return buildAbility(grants, user.id)
  }

  allowsAny(user: ServiceUser, rules: RequiredRule[]): boolean {
    const ability = this.createForUser(user)
    return rules.some(rule => ability.can(rule.action, rule.subject))
  }
}
