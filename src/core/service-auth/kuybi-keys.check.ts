import { Injectable } from '@nestjs/common'
import { HealthIndicatorService } from '@nestjs/terminus'

import { DependencyCheck } from '@core/health/dependency-check'

import { KuybiKeys } from './kuybi-keys'

/** Without Kuybi's keys nobody can be recognized, so the service is not ready */
@Injectable()
export class KuybiKeysCheck extends DependencyCheck {
  readonly key = 'sign_in_keys'
  readonly required = true

  constructor(
    private readonly keys: KuybiKeys,
    private readonly indicators: HealthIndicatorService
  ) {
    super()
  }

  async isHealthy(key: string) {
    const indicator = this.indicators.check(key)
    return this.keys.loaded ? indicator.up() : indicator.down()
  }
}
