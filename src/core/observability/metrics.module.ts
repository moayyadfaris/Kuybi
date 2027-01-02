import { Controller, Module, UseGuards } from '@nestjs/common'
import { PrometheusController, PrometheusModule } from '@willsoto/nestjs-prometheus'

import { MetricsTokenGuard } from './metrics-token.guard'

// A guard on the route, not a rule on the path: Express also serves /metrics/ and /METRICS
@Controller()
@UseGuards(MetricsTokenGuard)
class MetricsController extends PrometheusController {}

/** /metrics, with the process metrics. Features provide their own counters. */
@Module({
  imports: [
    PrometheusModule.register({
      path: '/metrics',
      controller: MetricsController,
      defaultMetrics: { enabled: true }
    })
  ]
})
export class MetricsModule {}
