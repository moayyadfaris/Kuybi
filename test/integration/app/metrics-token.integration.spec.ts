/** /metrics with and without METRICS_TOKEN, as Prometheus or a stranger asks for it */
import { ConfigService } from '@nestjs/config'

import { MetricsModule } from '@core/observability/metrics.module'

import { createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'

const TOKEN = 'a-long-random-metrics-token'

describe('/metrics', () => {
  let t: HttpTestApp
  const use = (token: string) => t.app.get(ConfigService).set('metrics.token', token)
  const scrape = (path = '/metrics') => t.http().get(path)

  beforeAll(async () => {
    t = await createHttpTestApp([MetricsModule])
  })
  afterAll(() => t.close())

  it('is open while no token is set', async () => {
    use('')
    const { text, headers } = await scrape().expect(200)
    expect(headers['content-type']).toContain('text/plain')
    expect(text).toContain('process_cpu_user_seconds_total')
  })

  describe('with a token', () => {
    beforeAll(() => use(TOKEN))

    it('answers whoever sends it', async () => {
      const { text, headers } = await scrape().set('Authorization', `Bearer ${TOKEN}`).expect(200)
      expect(headers['content-type']).toContain('text/plain')
      expect(text).toContain('process_cpu_user_seconds_total')
      // The name of the scheme may be in any case (RFC 9110)
      await scrape().set('Authorization', `bearer ${TOKEN}`).expect(200)
    })

    it.each([
      undefined,
      '',
      'Bearer',
      'Bearer ',
      `Bearer ${TOKEN}x`,
      `Bearer ${TOKEN.slice(1)}`,
      `Basic ${TOKEN}`,
      TOKEN
    ])('refuses "%s"', async header => {
      const request = scrape()
      if (header !== undefined) void request.set('Authorization', header)
      const { text, headers } = await request.expect(401)
      expect(headers['www-authenticate']).toBe('Bearer')
      expect(text).not.toContain('process_cpu')
    })

    // Express serves these as the same route, which a proxy's rule can miss
    it.each(['/metrics/', '/METRICS', '/metrics?x=1'])('refuses %s too', async path => {
      const { text } = await scrape(path).expect(401)
      expect(text).not.toContain('process_cpu')
    })

    it('does not accept the access token of a person, even a super admin', async () => {
      const root = await t.signUp(`metrics-${Date.now()}@metrics.test`, 'super-admin')
      await scrape().set(root.auth).expect(401)
    })
  })
})
