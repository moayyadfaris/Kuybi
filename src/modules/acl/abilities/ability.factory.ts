import { Injectable } from '@nestjs/common'

import {
  Ability,
  AbilitySource,
  Action,
  buildAbility,
  RequiredRule,
  SUPER_ADMIN_ROLE
} from '@core/authorization'

import { liveRoles } from '../entities/live-roles'
import { AclPrincipal } from '../types/acl-principal'
import { Subject } from '../types/subjects.enum'

export type AppAbility = Ability<Subject>

/** Builds abilities from the roles and permissions in the database */
@Injectable()
export class AbilityFactory extends AbilitySource {
  /**
   * The user's ability: the permissions of their live roles (see liveRoles), with
   * super-admins allowed everything. No user (unauthenticated) may do nothing.
   */
  createForUser(user: AclPrincipal | null | undefined): AppAbility {
    if (!user) return buildAbility<Subject>([])

    const roles = liveRoles(user)
    if (roles.some(role => role.name === SUPER_ADMIN_ROLE)) {
      return buildAbility<Subject>([{ action: Action.Manage, subject: Subject.All }])
    }

    const permissions = roles.flatMap(role =>
      (role.rolePermissions ?? []).map(({ permission }) => permission)
    )
    return buildAbility<Subject>(permissions, user.id)
  }

  allowsAny(user: AclPrincipal, rules: RequiredRule<Subject>[]): boolean {
    const ability = this.createForUser(user)
    return rules.some(rule => ability.can(rule.action, rule.subject))
  }
}
