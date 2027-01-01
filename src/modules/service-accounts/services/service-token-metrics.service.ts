import { Injectable } from '@nestjs/common'
import { Counter } from '@prometheus-io/client'
import { InjectMetric, makeCounterProvider } from '@willsoto/nestjs-prometheus'

/** Counting must never cost a service its token, so failures are ignored */
@Injectable()
export class ServiceTokenMetrics {
  constructor(
    @InjectMetric('service_tokens_issued_total') private readonly issued: Counter<string>
  ) {}

  /** Not by audience: callers choose it freely, and every value would be a new series */
  countIssued(service: string) {
    try {
      this.issued.labels(service).inc()
    } catch {
      // See above
    }
  }
}

export const serviceTokenMetricsProviders = [
  ServiceTokenMetrics,
  makeCounterProvider({
    name: 'service_tokens_issued_total',
    help: 'Tokens given to services, by the service that asked',
    labelNames: ['service']
  })
]
