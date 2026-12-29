import { Injectable } from '@nestjs/common'
import { Counter } from '@prometheus-io/client'
import { InjectMetric, makeCounterProvider } from '@willsoto/nestjs-prometheus'

/** Sign-in counters. Counting must never break a sign-in, so failures are ignored. */
@Injectable()
export class AuthMetrics {
  constructor(
    @InjectMetric('user_logins_total') private readonly logins: Counter<string>,
    @InjectMetric('auth_failed_logins_total') private readonly failedLogins: Counter<string>
  ) {}

  incrementUserLogin(role: string) {
    try {
      this.logins.labels(role).inc()
    } catch {
      // See above
    }
  }

  incrementFailedLogin(reason: string) {
    try {
      this.failedLogins.labels(reason).inc()
    } catch {
      // See above
    }
  }
}

export const authMetricsProviders = [
  AuthMetrics,
  makeCounterProvider({
    name: 'user_logins_total',
    help: 'Total number of user logins',
    labelNames: ['role']
  }),
  makeCounterProvider({
    name: 'auth_failed_logins_total',
    help: 'Failed login attempts by reason',
    labelNames: ['reason'] // user_not_found | invalid_password | account_locked | user_inactive
  })
]
