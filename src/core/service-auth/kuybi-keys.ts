import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { errorMessage } from '@shared/utils/error.util'
import { JWKS_PATH } from '@shared/utils/raw-paths'
import { JsonWebKey, KeyObject } from 'crypto'

import { readPublicKey, tokenError } from '@core/auth/token-keyring'

const FETCH_TIMEOUT_MS = 5_000
/** Also how long a key removed from Kuybi (a leaked one) is still accepted here */
const REFRESH_MS = 5 * 60_000
/** Without keys nobody can be recognized: try often */
const RETRY_MS = 5_000
/** Anyone can send a token with a made-up key id: ask Kuybi about them this often at most */
const UNKNOWN_KEY_INTERVAL_MS = 60_000

/**
 * Kuybi's public keys, fetched from its JWKS address and kept in memory. While Kuybi is
 * down the keys already known keep working. A service that never got any answers 503 and
 * reports "not ready", because it cannot tell a valid token from a forged one.
 */
@Injectable()
export class KuybiKeys implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KuybiKeys.name)
  private readonly address: string
  private keys = new Map<string, KeyObject>()
  /** The last answer was usable, so a key id missing from it does not exist */
  private upToDate = false
  private lastFetch = 0
  private fetching?: Promise<void>
  private timer?: NodeJS.Timeout
  private stopped = false

  constructor(config: ConfigService) {
    this.address = `${config.getOrThrow<string>('signIn.url')}${JWKS_PATH}`
  }

  /** Does not wait: the service starts, and reports "not ready" until it has keys */
  onModuleInit(): void {
    void this.keepFresh()
  }

  onModuleDestroy(): void {
    this.stopped = true
    clearTimeout(this.timer)
  }

  get loaded(): boolean {
    return this.keys.size > 0
  }

  /** The key with this id; throws 503 when that cannot be known now, else a token error */
  async find(kid: string): Promise<KeyObject> {
    if (!this.keys.has(kid) && (this.fetching || this.mayAsk())) await this.refresh()

    const key = this.keys.get(kid)
    if (key) return key
    if (!this.upToDate) {
      throw new ServiceUnavailableException('Sign-in cannot be checked now: no keys from Kuybi')
    }
    throw tokenError('no key for this token')
  }

  /** Fetches the keys; a failure is logged and leaves the known ones in place */
  refresh(): Promise<void> {
    this.fetching ??= this.fetch().finally(() => (this.fetching = undefined))
    return this.fetching
  }

  private mayAsk(): boolean {
    return Date.now() - this.lastFetch >= (this.loaded ? UNKNOWN_KEY_INTERVAL_MS : RETRY_MS)
  }

  private async fetch(): Promise<void> {
    this.lastFetch = Date.now()
    try {
      const response = await fetch(this.address, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: 'error'
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)

      const { keys } = (await response.json()) as { keys?: JsonWebKey[] }
      if (!Array.isArray(keys)) throw new Error('not a key set')
      const usable = keys.map(readPublicKey).filter(key => key !== null)
      // Replaced, not merged: a key that Kuybi removed must stop working
      this.keys = new Map(usable.map(({ kid, key }) => [kid, key]))
      this.upToDate = this.loaded
      if (!this.loaded) {
        this.logger.error(`${this.address} has no keys: is shared sign-in on (JWT_KEYS_FILE)?`)
      }
    } catch (error) {
      this.upToDate = false
      this.logger.warn(`Could not fetch Kuybi's keys from ${this.address}: ${errorMessage(error)}`)
    }
  }

  private async keepFresh(): Promise<void> {
    await this.refresh()
    if (this.stopped) return
    this.timer = setTimeout(() => void this.keepFresh(), this.loaded ? REFRESH_MS : RETRY_MS)
    this.timer.unref()
  }
}
