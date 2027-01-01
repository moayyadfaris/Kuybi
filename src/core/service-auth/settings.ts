import { isLocalEnvironment } from '@shared/utils/environment'
import { SERVICE_NAME_MAX_LENGTH, SERVICE_NAME_PATTERN } from '@shared/utils/service-name'
import { IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator'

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
  /** This service's name in Kuybi; empty: it accepts no calls from services */
  serviceName: string
  /** Its secret from Kuybi; empty: it cannot call other services */
  serviceSecret: string
  /** Plain http to Kuybi and other services: in development, or chosen for a private network */
  allowHttp: boolean
}

const isOn = (value: unknown) => /^(true|1|yes|on)$/i.test(String(value ?? ''))

/** The `signIn` block of a service's configuration */
export const signInSettings = (): SignInSettings => ({
  url: (process.env.KUYBI_URL ?? '').replace(/\/+$/, ''),
  issuer: process.env.JWT_ISSUER || 'kuybi',
  audience: process.env.JWT_AUDIENCE || 'kuybi',
  serviceName: process.env.KUYBI_SERVICE_NAME ?? '',
  serviceSecret: process.env.KUYBI_SERVICE_SECRET ?? '',
  // Without NODE_ENV the application runs as development
  allowHttp:
    isOn(process.env.KUYBI_ALLOW_HTTP) || isLocalEnvironment(process.env.NODE_ENV || 'development')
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

  @ValidateIf((env: ServiceEnvironment) => !!env.KUYBI_SERVICE_NAME)
  @MaxLength(SERVICE_NAME_MAX_LENGTH)
  @Matches(SERVICE_NAME_PATTERN, {
    message: "KUYBI_SERVICE_NAME must be this service's name in Kuybi, such as orders"
  })
  KUYBI_SERVICE_NAME?: string

  @ValidateIf((env: ServiceEnvironment) => !!env.KUYBI_SERVICE_SECRET)
  @Matches(/^kuybi_svc_[\w-]{43}$/, {
    message: 'KUYBI_SERVICE_SECRET must be a secret that Kuybi showed for this service'
  })
  KUYBI_SERVICE_SECRET?: string
}

/** Checks a service's environment; throws to refuse the start */
export function validateService<T extends ServiceEnvironment>(
  schema: new () => T,
  config: Record<string, unknown>
): T {
  const validated = validateEnvironment(schema, config)
  refuseInDeployment(config, env => {
    const problems = [...secretProblems(config, ['DB_PASSWORD'], env), ...baseProblems(config, env)]
    if (!isOn(config.KUYBI_ALLOW_HTTP) && !validated.KUYBI_URL.startsWith('https://')) {
      problems.push(
        `KUYBI_URL must use https in ${env} (or set KUYBI_ALLOW_HTTP=true on a private network)`
      )
    }
    return problems
  })
  return validated
}
