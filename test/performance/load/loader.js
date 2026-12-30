/**
 * Sends requests from a fixed number of connections, each waiting for its answer before
 * the next request, and prints what came back as JSON. Runs in the loader container:
 *
 *   node /loader.js '{"scenario":"profile","connections":32,"warmup":2,"seconds":5}'
 *
 * Connections are spread over all copies of an application, as a load balancer would.
 */
const { lookup } = require('node:dns/promises')
const http = require('node:http')
const { randomInt } = require('node:crypto')

const { scenario, connections, warmup, seconds } = JSON.parse(process.argv[2])
const PEOPLE = 10_000
const PASSWORD = 'Load-Test-Passw0rd!'
const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity })
const hosts = {}

function send(app, connection, method, path, { token, body } = {}) {
  const payload = body && JSON.stringify(body)
  const copies = hosts[app]
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        agent,
        host: copies[connection % copies.length],
        port: 4040,
        method,
        path,
        headers: {
          // Another client each time: limits per address are part of the application
          'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
          ...(token && { authorization: `Bearer ${token}` }),
          ...(payload && {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload)
          })
        }
      },
      response => {
        let text = ''
        response.setEncoding('utf8')
        response.on('data', chunk => (text += chunk))
        response.on('end', () => resolve({ status: response.statusCode, text }))
        response.on('error', reject)
      }
    )
    request.on('error', reject)
    request.end(payload)
  })
}

const login = (connection, person) =>
  send('kuybi', connection, 'POST', '/api/v1/auth/login', {
    body: { email: `person${person}@example.com`, password: PASSWORD }
  })

/** Each returns the requests of one step; `me` is the signed-in person of a connection */
const SCENARIOS = {
  'sign-in': { run: c => [() => login(c, randomInt(PEOPLE) + 1)] },
  profile: {
    signIn: true,
    run: (c, me) => [() => send('kuybi', c, 'GET', '/api/v1/users/me', me)]
  },
  'session-check': {
    signIn: true,
    run: (c, me) => [() => send('kuybi', c, 'GET', '/api/v1/auth/session/check', me)]
  },
  'public-list': { run: c => [() => send('kuybi', c, 'GET', '/api/web/v1/stories?limit=20')] },
  'note-read': {
    signIn: true,
    run: (c, me) => [() => send('service', c, 'GET', `/api/v1/notes/${me.note}`, me)]
  },
  'note-read-after-asking': {
    signIn: true,
    run: (c, me) => [
      () => send('kuybi', c, 'GET', '/api/v1/auth/session/check', me),
      () => send('service', c, 'GET', `/api/v1/notes/${me.note}`, me)
    ]
  },
  'note-write': {
    signIn: true,
    run: (c, me) => [
      () =>
        send('service', c, 'POST', '/api/v1/notes', {
          ...me,
          body: { title: 'Load test', body: 'Counted by the worker after the answer.' }
        })
    ]
  }
}

async function person(connection) {
  const { status, text } = await login(connection, connection + 1)
  if (status !== 201) throw new Error(`sign-in failed: ${status} ${text}`)
  const me = { token: JSON.parse(text).data.accessToken }
  const notes = await send('service', connection, 'GET', '/api/v1/notes?limit=1', me)
  if (notes.status !== 200) throw new Error(`notes failed: ${notes.status} ${notes.text}`)
  return { ...me, note: JSON.parse(notes.text).data[0].id }
}

async function main() {
  for (const app of ['kuybi', 'service']) {
    hosts[app] = (await lookup(app, { all: true, family: 4 })).map(({ address }) => address)
  }
  const { signIn, run } = SCENARIOS[scenario]
  const people = signIn
    ? await Promise.all(Array.from({ length: connections }, (_, c) => person(c)))
    : []

  // run.js samples the CPU use from here on, not while people sign in
  console.error('started')
  const times = []
  const errors = {}
  const from = performance.now() + warmup * 1000
  const until = from + seconds * 1000
  await Promise.all(
    Array.from({ length: connections }, async (_, connection) => {
      while (performance.now() < until) {
        const start = performance.now()
        let failure
        for (const step of run(connection, people[connection])) {
          const { status } = await step().catch(error => ({ status: error.code ?? error.message }))
          if (!(status >= 200 && status < 300)) failure = status
        }
        const end = performance.now()
        // Counted when it ends inside the measured time
        if (end < from || end > until) continue
        if (failure) errors[failure] = (errors[failure] ?? 0) + 1
        else times.push(end - start)
      }
    })
  )

  times.sort((a, b) => a - b)
  const at = share => times[Math.min(times.length - 1, Math.floor(times.length * share))] ?? null
  console.log(
    JSON.stringify({
      perSecond: times.length / seconds,
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      errors,
      copies: { kuybi: hosts.kuybi.length, service: hosts.service.length }
    })
  )
  agent.destroy()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
