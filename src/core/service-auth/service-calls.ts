import { Injectable, Logger, Module, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { errorMessage, errorProperty } from '@shared/utils/error.util'
import { SERVICE_TOKEN_PATH } from '@shared/utils/raw-paths'
import { isServiceName } from '@shared/utils/service-name'

const TOKEN_TIMEOUT_MS = 5_000
/** For a call that brings no signal of its own; fetch alone would wait for minutes */
const CALL_TIMEOUT_MS = 10_000
/** After a failure Kuybi is asked again this often at most, however many calls there are */
const RETRY_MS = 5_000
/** A token must outlive the request that carries it, and a small difference in clocks */
const MARGIN_MS = 30_000

const NOT_CONFIGURED = 'KUYBI_SERVICE_NAME and KUYBI_SERVICE_SECRET are not both set'

interface Access {
  token?: string
  askedAt: number
  /** From then on a new one is asked for, while this one still works */
  renewAt: number
  usableUntil: number
  /** The called service did not accept the token */
  refused?: boolean
  renewing?: Promise<void>
  failure?: { error: Error; at: number }
}

/**
 * Calls other services as this one (docs/adr/0015). Kuybi gives a token for each of them; it
 * is kept in memory and renewed after half its life, so calls go on for some minutes while
 * Kuybi is down.
 */
@Injectable()
export class ServiceCalls {
  private readonly logger = new Logger(ServiceCalls.name)
  private readonly name: string
  private readonly secret: string
  private readonly address: string
  private readonly allowHttp: boolean
  private readonly accesses = new Map<string, Access>()

  constructor(config: ConfigService) {
    this.name = config.getOrThrow<string>('signIn.serviceName')
    this.secret = config.getOrThrow<string>('signIn.serviceSecret')
    this.allowHttp = config.getOrThrow<boolean>('signIn.allowHttp')
    this.address = `${config.getOrThrow<string>('signIn.url')}${SERVICE_TOKEN_PATH}`
    // Made only where ServiceCallsModule is imported
    if (!this.configured) this.logger.error(`${NOT_CONFIGURED}: every call to a service fails`)
  }

  /**
   * Like the global fetch, with a token for the service of this name in Kuybi. Any answer is
   * returned, 4xx and 5xx too. Throws 503 when there is no token, and what fetch throws when
   * the service cannot be reached. Redirects are refused: they could take the token elsewhere.
   */
  async fetch(service: string, url: string | URL, init: RequestInit = {}): Promise<Response> {
    if (!this.configured) throw new Error(NOT_CONFIGURED)
    if (!isServiceName(service)) throw new Error(`"${service}" is not the name of a service`)
    const { protocol, origin } = new URL(url)
    if (protocol !== 'https:' && !(protocol === 'http:' && this.allowHttp)) {
      throw new Error(
        `${origin} must use https (or set KUYBI_ALLOW_HTTP=true on a private network)`
      )
    }

    const access = this.accessTo(service)
    const token = await this.tokenOf(service, access)
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    const response = await fetch(url, {
      ...init,
      headers,
      redirect: 'error',
      signal: init.signal ?? AbortSignal.timeout(CALL_TIMEOUT_MS)
    })
    // Kuybi may have replaced its key: the next call asks for a new token. Not for one that is
    // new already: then the refusal has another reason, and asking each time would not help.
    if (response.status === 401 && access.token === token) {
      access.refused = Date.now() - access.askedAt >= RETRY_MS
    }
    return response
  }

  private get configured(): boolean {
    return !!this.name && !!this.secret
  }

  private accessTo(service: string): Access {
    let access = this.accesses.get(service)
    if (!access) this.accesses.set(service, (access = { askedAt: 0, renewAt: 0, usableUntil: 0 }))
    return access
  }

  private async tokenOf(service: string, access: Access): Promise<string> {
    const now = Date.now()
    const usable = () => !!access.token && Date.now() < access.usableUntil
    const mayAsk = !access.failure || now - access.failure.at >= RETRY_MS
    if ((access.refused || now >= access.renewAt) && mayAsk) {
      access.renewing ??= this.renew(service, access).finally(() => (access.renewing = undefined))
    }
    if (!usable() || access.refused) await access.renewing
    if (usable()) return access.token as string

    const reason = access.failure?.error.message ?? 'it expired at once'
    throw new ServiceUnavailableException(`No token for calling ${service}: ${reason}`)
  }

  /** Never throws: what went wrong is kept, and the token already there keeps working */
  private async renew(service: string, access: Access): Promise<void> {
    const asked = Date.now()
    try {
      const { token, seconds } = await this.askKuybi(service)
      const life = seconds * 1000
      access.token = token
      access.askedAt = asked
      access.refused = false
      access.renewAt = asked + life / 2
      access.usableUntil = asked + life - Math.min(MARGIN_MS, life / 4)
      access.failure = undefined
    } catch (error) {
      access.failure = { error: new Error(errorMessage(error)), at: Date.now() }
      this.logger.warn(`No new token for calling ${service}: ${errorMessage(error)}`)
    }
  }

  private async askKuybi(audience: string): Promise<{ token: string; seconds: number }> {
    const response = await fetch(this.address, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.name,
        client_secret: this.secret,
        audience
      }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      redirect: 'error'
    }).catch((error: unknown) => {
      // fetch itself says only "fetch failed"; its cause says why, such as ECONNREFUSED
      const cause = errorProperty(error, 'cause')
      const reason = errorProperty<string>(cause, 'code') ?? errorMessage(cause ?? error)
      throw new Error(`Kuybi did not answer (${reason})`)
    })
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!response.ok) {
      const reason = [body?.error, body?.error_description].filter(Boolean).join(', ')
      throw new Error(`Kuybi answered ${response.status}${reason && ` (${reason})`}`)
    }
    const { access_token: token, expires_in: seconds } = body ?? {}
    if (typeof token !== 'string' || !token || typeof seconds !== 'number' || !(seconds > 0)) {
      throw new Error('Kuybi did not answer with a token')
    }
    return { token, seconds }
  }
}

/** Import it in the module, of the API or the worker, that calls other services */
@Module({ providers: [ServiceCalls], exports: [ServiceCalls] })
export class ServiceCallsModule {}
