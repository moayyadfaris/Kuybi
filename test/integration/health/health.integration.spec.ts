/**
 * Health endpoints as probes read them: a load balancer or Kubernetes looks at the HTTP
 * status, not the body. An instance whose database or cache is unreachable must answer
 * 503 on /health/ready (and /health), so traffic is routed away from it.
 */
import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { TypeOrmHealthIndicator } from '@nestjs/terminus'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'

import { S3HealthIndicator } from '@modules/attachments/health/s3.health'

import { HealthModule } from '@core/health/health.module'

import { createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'

/** As in the application: every route is limited unless it says otherwise */
@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }]
})
class RateLimitModule {}

describe('Health endpoints', () => {
  let t: HttpTestApp

  beforeAll(async () => {
    t = await createHttpTestApp([HealthModule, RateLimitModule], { resetTables: [] })
  })

  // No network calls from tests: the S3 check answers "up" (its own logic is not under test)
  beforeEach(() =>
    jest
      .spyOn(S3HealthIndicator.prototype, 'isHealthy')
      .mockImplementation(async key => ({ [key]: { status: 'up' } }))
  )
  afterEach(() => jest.restoreAllMocks())
  afterAll(() => t.close())

  it('reports ready when the database and the cache answer', async () => {
    const res = await t.http().get('/api/health/ready').expect(200)
    expect(res.body.data).toMatchObject({ status: 'ready' })
  })

  // A proxy that checks every 2 seconds would otherwise use up the limit, read 429 as
  // "unhealthy" and take every instance out
  it.each(['ready', 'live'])('does not count /%s against the rate limit', async probe => {
    const limited = await t.http().get('/api/health')
    expect(limited.headers).toHaveProperty('x-ratelimit-limit')
    const res = await t.http().get(`/api/health/${probe}`).expect(200)
    expect(res.headers).not.toHaveProperty('x-ratelimit-limit')
  })

  it('answers 503 on /ready when the cache is down', async () => {
    jest.spyOn(t.cache, 'isHealthy').mockResolvedValue(false)
    await t.http().get('/api/health/ready').expect(503)
  })

  it('answers 503 on /ready when the database is down', async () => {
    // A transient provider: spy on every instance
    jest
      .spyOn(TypeOrmHealthIndicator.prototype, 'pingCheck')
      .mockRejectedValue(new Error('connection refused'))
    await t.http().get('/api/health/ready').expect(503)
  })

  it('answers 503 on /health when the cache is down', async () => {
    jest.spyOn(t.cache, 'isHealthy').mockResolvedValue(false)
    const res = await t.http().get('/api/health').expect(503)
    expect(JSON.stringify(res.body)).toContain('redis')
  })
})
