import { InjectQueue } from '@nestjs/bullmq'
import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common'
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags
} from '@nestjs/swagger'
import {
  DiskHealthIndicator,
  HealthCheck,
  HealthCheckService,
  HealthIndicatorFunction,
  HealthIndicatorService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator
} from '@nestjs/terminus'
import { SkipThrottle } from '@nestjs/throttler'
import { Queue } from 'bullmq'

import { CacheService } from '../cache/services/cache.service'
import { QueueName } from '../queues/jobs/types'

import { DEPENDENCY_CHECKS, DependencyCheck } from './dependency-check'

/**
 * Probes. They answer 503 when unhealthy: load balancers and Kubernetes read the HTTP
 * status, not the body.
 * - /health/live: the process runs (restart it otherwise)
 * - /health/ready: it can serve requests: database, cache and every required dependency
 *   answer (take it out of rotation otherwise)
 * - /health: everything, for monitoring: also the queue Redis, memory, disk and the
 *   dependencies the application added
 *
 * The first two have no rate limit. A load balancer asks every few seconds from one address,
 * and would read 429 as unhealthy and take out every instance at once.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
    private readonly disk: DiskHealthIndicator,
    private readonly cacheService: CacheService,
    @Inject(DEPENDENCY_CHECKS) private readonly dependencies: DependencyCheck[],
    @InjectQueue(QueueName.DEAD_LETTER) private readonly queue: Queue
  ) {}

  @Get()
  @ApiOperation({ summary: 'Check every dependency' })
  @HealthCheck()
  @ApiOkResponse({ description: 'Every dependency is healthy' })
  @ApiServiceUnavailableResponse({ description: 'A dependency is unhealthy' })
  async check() {
    const checks: HealthIndicatorFunction[] = [
      () => this.db.pingCheck('database'),
      () => this.redis(),
      () => this.queueRedis(),
      // Heap 300 MB, RSS 500 MB (PM2 restarts the API at 500 MB)
      () => this.memory.checkHeap('memory_heap', 300 * 1024 * 1024),
      () => this.memory.checkRSS('memory_rss', 500 * 1024 * 1024),
      () => this.disk.checkStorage('disk', { path: '/', thresholdPercent: 0.95 })
    ]
    for (const dependency of this.dependencies) {
      if (dependency.enabled()) checks.push(() => dependency.isHealthy(dependency.key))
    }

    const result = await this.health.check(checks)
    return { status: result.status, checks: result.details }
  }

  @Get('ready')
  @SkipThrottle()
  @ApiOperation({ summary: 'Check readiness (database and cache)' })
  @ApiOkResponse({ description: 'Ready: the database and the cache answer' })
  @ApiServiceUnavailableResponse({ description: 'Not ready' })
  async ready() {
    const required = this.dependencies.filter(check => check.required && check.enabled())
    const [database, redis, ...others] = await Promise.all([
      this.db.pingCheck('database').then(
        () => true,
        () => false
      ),
      this.cacheService.isHealthy().catch(() => false),
      ...required.map(check =>
        check.isHealthy(check.key).then(
          result => result[check.key].status === 'up',
          () => false
        )
      )
    ])
    const ready = database && redis && others.every(Boolean)
    const body = {
      status: ready ? 'ready' : 'not ready',
      checks: {
        database: database ? 'healthy' : 'unhealthy',
        redis: redis ? 'healthy' : 'unhealthy',
        ...Object.fromEntries(
          required.map(({ key }, i) => [key, others[i] ? 'healthy' : 'unhealthy'])
        )
      },
      timestamp: new Date().toISOString()
    }
    if (!ready) throw new ServiceUnavailableException(body)
    return body
  }

  @Get('live')
  @SkipThrottle()
  @ApiOperation({ summary: 'Check liveness' })
  @ApiOkResponse({ description: 'Liveness check' })
  live() {
    return { status: 'alive', timestamp: new Date().toISOString() }
  }

  private async redis() {
    const indicator = this.indicators.check('redis')
    return (await this.cacheService.isHealthy().catch(() => false))
      ? indicator.up()
      : indicator.down()
  }

  /** The Redis database the queues use (REDIS_QUEUE_DB), apart from the cache's */
  private async queueRedis() {
    const indicator = this.indicators.check('queue_redis')
    try {
      // Any round trip to the queue database will do
      await this.queue.getJobCounts('waiting')
      return indicator.up()
    } catch (error) {
      return indicator.down({ error: (error as Error).message })
    }
  }
}
