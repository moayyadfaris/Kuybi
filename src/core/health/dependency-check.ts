import { HealthIndicatorResult } from '@nestjs/terminus'

/**
 * A dependency that only one edition or feature has (S3, another service). Register it with
 * HealthModule.with(...): it is then part of /health.
 */
export abstract class DependencyCheck {
  /** Its name in the answer */
  abstract readonly key: string
  /** Requests cannot be served without it: part of /health/ready too */
  readonly required: boolean = false

  /** False: not configured here, so not checked */
  enabled(): boolean {
    return true
  }

  abstract isHealthy(key: string): Promise<HealthIndicatorResult>
}

export const DEPENDENCY_CHECKS = Symbol('DEPENDENCY_CHECKS')
