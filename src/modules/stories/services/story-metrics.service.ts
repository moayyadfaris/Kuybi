import { Injectable } from '@nestjs/common'
import { Counter } from '@prometheus-io/client'
import { InjectMetric, makeCounterProvider } from '@willsoto/nestjs-prometheus'

@Injectable()
export class StoryMetrics {
  constructor(
    @InjectMetric('stories_created_total') private readonly storiesCreated: Counter<string>
  ) {}

  incrementStoryCreated(type: string, status: string) {
    try {
      this.storiesCreated.labels(type, status).inc()
    } catch {
      // Counting must never break saving a story
    }
  }
}

export const storyMetricsProviders = [
  StoryMetrics,
  makeCounterProvider({
    name: 'stories_created_total',
    help: 'Total number of stories created',
    labelNames: ['type', 'status'] // e.g. type=text, status=draft
  })
]
