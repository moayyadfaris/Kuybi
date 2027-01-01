import { ConfigService } from '@nestjs/config'
import { createServer, IncomingMessage, Server, ServerResponse } from 'http'
import { AddressInfo } from 'net'

import { ServiceCalls } from '@core/service-auth'

const MINUTE = 60_000

describe('ServiceCalls', () => {
  let server: Server
  let url: string
  /** Forms that Kuybi received */
  let asked: URLSearchParams[]
  /** Calls that reached the other service */
  let received: { url?: string; method?: string; authorization?: string; body: string }[]
  let kuybi: (res: ServerResponse) => void
  let other: (res: ServerResponse, req: IncomingMessage) => void
  let now: number

  const json = (res: ServerResponse, status: number, body: object) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const gives = (seconds = 600) =>
    (kuybi = res => {
      json(res, 200, {
        access_token: `t${asked.length}`,
        token_type: 'Bearer',
        expires_in: seconds
      })
    })
  const down = () => (kuybi = res => void res.destroy())
  const calls = (signIn: object = {}) =>
    new ServiceCalls(
      new ConfigService({
        signIn: { url, serviceName: 'orders', serviceSecret: 's3cret', allowHttp: true, ...signIn }
      })
    )
  const used = () => received.map(({ authorization }) => authorization?.replace('Bearer ', ''))
  /** A renewal goes on behind the call that started it */
  const settle = () => new Promise(resolve => setTimeout(resolve, 50))

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = ''
      req.on('data', chunk => (body += chunk))
      req.on('end', () => {
        if (req.url === '/oauth/token') {
          asked.push(new URLSearchParams(body))
          return kuybi(res)
        }
        const { authorization } = req.headers
        received.push({ url: req.url, method: req.method, authorization, body })
        return other(res, req)
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  beforeEach(() => {
    asked = []
    received = []
    gives()
    other = res => json(res, 201, { ok: true })
    now = Date.now()
    jest.spyOn(Date, 'now').mockImplementation(() => now)
  })

  afterEach(() => jest.restoreAllMocks())

  afterAll(async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })

  it('asks Kuybi for a token for that service and sends the request with it', async () => {
    const response = await calls().fetch('billing', `${url}/refunds`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: 'Bearer of-a-person' },
      body: '{"amount":5}'
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ ok: true })
    expect(Object.fromEntries(asked[0])).toEqual({
      grant_type: 'client_credentials',
      client_id: 'orders',
      client_secret: 's3cret',
      audience: 'billing'
    })
    expect(received).toEqual([
      { url: '/refunds', method: 'POST', authorization: 'Bearer t1', body: '{"amount":5}' }
    ])
  })

  it('asks once for many calls at the same time, and once for each service', async () => {
    const services = calls()
    await Promise.all(Array.from({ length: 20 }, () => services.fetch('billing', url)))
    expect(asked).toHaveLength(1)
    await services.fetch('stock', url)
    expect(asked.map(form => form.get('audience'))).toEqual(['billing', 'stock'])
    expect(used().at(-1)).toBe('t2')
  })

  it('renews after half the life, without making a call wait', async () => {
    const services = calls()
    await services.fetch('billing', url)
    now += 4 * MINUTE
    await services.fetch('billing', url)
    expect(asked).toHaveLength(1)
    now += 2 * MINUTE
    await services.fetch('billing', url)
    await settle()
    await services.fetch('billing', url)
    expect(asked).toHaveLength(2)
    expect(used()).toEqual(['t1', 't1', 't1', 't2'])
  })

  it('goes on while Kuybi is down, then fails clearly, then recovers', async () => {
    const services = calls()
    await services.fetch('billing', url)
    down()
    now += 9 * MINUTE
    await services.fetch('billing', url)
    await settle()
    expect(used()).toEqual(['t1', 't1'])

    now += MINUTE
    await expect(services.fetch('billing', url)).rejects.toMatchObject({
      status: 503,
      message: expect.stringMatching(
        /No token for calling billing: Kuybi did not answer \((?!fetch failed)/
      )
    })
    expect(received).toHaveLength(2)

    gives()
    now += 5_000
    await services.fetch('billing', url)
    expect(received).toHaveLength(3)
  })

  it('does not ask for each call while Kuybi refuses', async () => {
    kuybi = res => json(res, 401, { error: 'invalid_client', error_description: 'Wrong secret' })
    const services = calls()
    for (let i = 0; i < 5; i++) {
      await expect(services.fetch('billing', url)).rejects.toThrow(
        /Kuybi answered 401 \(invalid_client, Wrong secret\)/
      )
    }
    expect(asked).toHaveLength(1)
    now += 5_000
    await expect(services.fetch('billing', url)).rejects.toThrow()
    expect(asked).toHaveLength(2)
  })

  it('refuses an answer that is not a token', async () => {
    kuybi = res => json(res, 200, { success: true })
    await expect(calls().fetch('billing', url)).rejects.toThrow(/did not answer with a token/)
    kuybi = res => void res.end('<html>')
    await expect(calls().fetch('billing', url)).rejects.toThrow(/did not answer with a token/)
  })

  it('never follows a redirect, even if asked to', async () => {
    other = res => void res.writeHead(307, { location: '/elsewhere' }).end()
    await expect(calls().fetch('billing', url, { redirect: 'follow' })).rejects.toThrow()
    expect(received).toHaveLength(1)
  })

  it('gets a new token after the service refused the old one', async () => {
    const services = calls()
    await services.fetch('billing', url)
    now += MINUTE
    other = res => json(res, 401, {})
    expect((await services.fetch('billing', url)).status).toBe(401)
    other = res => json(res, 200, {})
    await services.fetch('billing', url)
    expect(used()).toEqual(['t1', 't1', 't2'])
  })

  it('does not ask again and again if the service refuses new tokens too', async () => {
    const services = calls()
    other = res => json(res, 401, {})
    for (let i = 0; i < 5; i++) await services.fetch('billing', url)
    expect(asked).toHaveLength(1)
  })

  it('keeps a refused token if Kuybi has no other', async () => {
    const services = calls()
    await services.fetch('billing', url)
    now += MINUTE
    other = res => json(res, 401, {})
    await services.fetch('billing', url)
    down()
    other = res => json(res, 200, {})
    expect((await services.fetch('billing', url)).status).toBe(200)
  })

  it('sends nothing over plain http unless that is allowed', async () => {
    const strict = calls({ allowHttp: false })
    await expect(strict.fetch('billing', url)).rejects.toThrow(/must use https/)
    await expect(calls().fetch('billing', 'ftp://billing/x')).rejects.toThrow(/must use https/)
    expect([asked, received]).toEqual([[], []])
  })

  it('says what is missing or wrong in the code', async () => {
    for (const missing of [{ serviceName: '' }, { serviceSecret: '' }]) {
      await expect(calls(missing).fetch('billing', url)).rejects.toThrow(/KUYBI_SERVICE_SECRET/)
    }
    await expect(calls().fetch(url, url)).rejects.toThrow(/not the name of a service/)
    expect(asked).toEqual([])
  })

  it('stops waiting when the caller says so', async () => {
    other = () => undefined
    const signal = AbortSignal.timeout(100)
    await expect(calls().fetch('billing', url, { signal })).rejects.toMatchObject({
      name: 'TimeoutError'
    })
  })
})
