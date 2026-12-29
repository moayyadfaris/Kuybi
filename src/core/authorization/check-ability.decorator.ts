import { SetMetadata } from '@nestjs/common'

import { Action } from './action'

export interface RequiredRule<S extends string = string> {
  action: Action
  subject: S
}

export const CHECK_ABILITY = 'check_ability'

/**
 * Protects a route with AbilityGuard: the user needs ANY of these permissions
 *
 * @example
 * @CheckAbility({ action: Action.Create, subject: Subject.Story })
 */
export const CheckAbility = <S extends string>(...requirements: RequiredRule<S>[]) =>
  SetMetadata(CHECK_ABILITY, requirements)
