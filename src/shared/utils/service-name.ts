/**
 * Name of a service, as in `create:service`: lowercase letters, digits and single dashes.
 * Other services write it in their permissions, so it never changes.
 */
export const SERVICE_NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
export const SERVICE_NAME_MAX_LENGTH = 40

export const isServiceName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= SERVICE_NAME_MAX_LENGTH &&
  SERVICE_NAME_PATTERN.test(value)

/** Who a service's token is about; a person's token has the id of a user instead */
export const serviceSubject = (name: string) => `service:${name}`

/** The name in such a subject; undefined if it is about anything else */
export function callerOf(subject: unknown): string | undefined {
  const name = typeof subject === 'string' && /^service:(.*)$/.exec(subject)?.[1]
  return isServiceName(name) ? name : undefined
}

/** The one service a token may be used at; a person's token has the plain audience */
export const serviceAudience = (audience: string, name: string) => `${audience}:${name}`
