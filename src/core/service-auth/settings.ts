import { IsOptional, IsString, Matches } from 'class-validator'

import {
  BaseEnvironment,
  baseProblems,
  IsBooleanText,
  refuseInDeployment,
  secretProblems,
  validateEnvironment
} from '@core/config/validation'

export interface SignInSettings {
  /** Kuybi's own address, without /api */
  url: string
  issuer: string
  audience: string
}

/** The `signIn` block of a service's configuration */
export const signInSettings = (): SignInSettings => ({
  url: (process.env.KUYBI_URL ?? '').replace(/\/+$/, ''),
  issuer: process.env.JWT_ISSUER || 'kuybi',
  audience: process.env.JWT_AUDIENCE || 'kuybi'
})

/** The variables of an application that trusts Kuybi's sign-in; add your own by extending it */
export class ServiceEnvironment extends BaseEnvironment {
  @Matches(/^https?:\/\/[^\s/]+/, { message: "KUYBI_URL must be Kuybi's http(s) address" })
  KUYBI_URL = ''

  // Who may sign in here is decided by the keys at KUYBI_URL: plain http must be a choice
  @IsBooleanText()
  @IsOptional()
  KUYBI_ALLOW_HTTP?: string

  // The same values as in Kuybi
  @IsString()
  @IsOptional()
  JWT_ISSUER?: string

  @IsString()
  @IsOptional()
  JWT_AUDIENCE?: string
}

/** Checks a service's environment; throws to refuse the start */
export function validateService<T extends ServiceEnvironment>(
  schema: new () => T,
  config: Record<string, unknown>
): T {
  const validated = validateEnvironment(schema, config)
  refuseInDeployment(config, env => {
    const problems = [...secretProblems(config, ['DB_PASSWORD'], env), ...baseProblems(config, env)]
    const allowHttp = /^(true|1|yes|on)$/i.test(String(config.KUYBI_ALLOW_HTTP ?? ''))
    if (!allowHttp && !validated.KUYBI_URL.startsWith('https://')) {
      problems.push(
        `KUYBI_URL must use https in ${env} (or set KUYBI_ALLOW_HTTP=true on a private network)`
      )
    }
    return problems
  })
  return validated
}
