import {
  createMongoAbility,
  ForcedSubject,
  MongoAbility,
  MongoQuery,
  RawRuleOf,
  subject as tagSubject
} from '@casl/ability'

import { Action } from './action'
import type { RequiredRule } from './check-ability.decorator'

/** Who is asking; an application's own user type has more */
export interface Principal {
  id: string
  email?: string
}

/** Every subject; granted with Action.Manage it allows everything */
export const ALL_SUBJECTS = 'all'

/** The role that may do everything, in Kuybi and in every service that trusts its sign-in */
export const SUPER_ADMIN_ROLE = 'super-admin'

/** An object tagged with its subject type, for checks against conditional rules */
export type SubjectInstance<S extends string = string> = Record<PropertyKey, unknown> &
  ForcedSubject<S>

/**
 * What a user may do, checked against a subject type (route-level checks) or a tagged
 * object (per-record checks). Conditions come from data, so they are untyped Mongo queries.
 */
export type Ability<S extends string = string> = MongoAbility<
  [Action, S | SubjectInstance<S>],
  MongoQuery
>

/** One permission: a raw CASL rule; `inverted` makes it a "cannot" */
export interface Grant<S extends string = string> {
  action: Action
  subject: S
  /** The value `${userId}` stands for the user's id; empty means unrestricted */
  conditions?: Record<string, unknown> | null
  fields?: string[] | null
  inverted?: boolean
}

/**
 * Tags a record with its subject type for a per-record check. Always tag explicitly:
 * records served from the cache are plain objects, which CASL would see as "Object"
 * and deny every conditional rule.
 */
export function asSubject<S extends string>(type: S, record: object): SubjectInstance<S> {
  return tagSubject(type, { ...record } as Record<PropertyKey, unknown>)
}

/** The ability of a user with these grants; none allows nothing */
export function buildAbility<S extends string>(grants: Grant<S>[], userId?: string): Ability<S> {
  const rules: RawRuleOf<Ability<S>>[] = []
  for (const { action, subject, conditions, fields, inverted } of grants) {
    // Field-level permissions are not enforced (policies check actions on records, not on
    // fields), and CASL answers "allowed" to a check without a field. So they fail closed:
    // a field-limited grant grants nothing, a field-limited "cannot" denies the whole
    // subject.
    if (fields?.length && !inverted) continue

    const restricted = conditions && Object.keys(conditions).length > 0
    rules.push({
      action,
      subject,
      conditions: restricted ? interpolate(conditions, userId) : undefined,
      inverted
    } as RawRuleOf<Ability<S>>)
  }
  return createMongoAbility<Ability<S>>(rules)
}

/**
 * Replaces the `${userId}` placeholder with the user's id. Top-level values only: a nested
 * `${userId}` is left as is (and matches nothing).
 */
const interpolate = (conditions: Record<string, unknown>, userId?: string): MongoQuery =>
  Object.fromEntries(
    Object.entries(conditions).map(([key, value]) => [key, value === '${userId}' ? userId : value])
  )

/**
 * Where AbilityGuard learns what a user may do. Kuybi reads the permissions of their roles from
 * the database; a service has them in code.
 */
export abstract class AbilitySource {
  /** Whether any of the rules is allowed, for some record of the subject */
  abstract allowsAny(user: Principal, rules: RequiredRule[]): boolean
}
