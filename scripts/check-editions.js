#!/usr/bin/env node
/**
 * Starts both editions as they run in production (built, separate processes, each with its
 * worker) and checks that they work side by side: one sign-in is accepted by both, a
 * sign-out reaches the service, and neither touches the other's jobs or database. Two more
 * services (lib/calling-services.js) check that a job of one can call the other.
 *
 * Usage: npm run build && npm run build:service && npm run check:editions
 *    or: npm run check:editions -- --service ../orders   (a built project of create:service)
 * Needs PostgreSQL and Redis (TEST_DB_*, TEST_REDIS_*). It creates three databases, removes
 * them at the end, and refuses to start unless Redis databases 12 and 13 are empty.
 */
const { spawn, spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { Queue } = require('bullmq')
const Redis = require('ioredis')
const { Client } = require('pg')

const env = process.env
const ROOT = path.resolve(__dirname, '..')
const KUYBI = path.join(ROOT, 'dist')
const { service: project } = parseArgs({ options: { service: { type: 'string' } } }).values
const PROJECT = project && path.resolve(env.INIT_CWD ?? '.', project)
const SERVICE = PROJECT ? path.join(PROJECT, 'dist') : path.join(ROOT, 'dist-service/service')
/** Also what its keys on the shared Redis start with */
const NAME = PROJECT ? require(path.join(PROJECT, 'package.json')).name : 'kuybi-service'
const REDIS_DB = 12
const REDIS_QUEUE_DB = 13
const PASSWORD = 'Str0ng!Passw0rd#9$'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'editions-'))
const pg = {
  host: env.TEST_DB_HOST || 'localhost',
  port: Number(env.TEST_DB_PORT || 5432),
  user: env.TEST_DB_USERNAME || 'postgres',
  password: env.TEST_DB_PASSWORD || 'postgres'
}
const redisAt = {
  host: env.TEST_REDIS_HOST || 'localhost',
  port: Number(env.TEST_REDIS_PORT || 6379)
}
const databases = {
  kuybi: 'kuybi_editions_check',
  service: 'kuybi_service_editions_check',
  calls: 'kuybi_calls_editions_check'
}
const children = []

const freePort = () =>
  new Promise(resolve => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/** Accepts every email and keeps its text */
function mailbox() {
  const mails = []
  const server = net.createServer(socket => {
    let message
    socket.on('error', () => {})
    socket.write('220 test\r\n')
    socket.on('data', chunk => {
      const text = chunk.toString()
      if (message !== undefined) {
        message += text
        if (!message.endsWith('\r\n.\r\n')) return
        mails.push(message)
        message = undefined
      } else if (/^DATA/i.test(text)) {
        message = ''
        return socket.write('354 go on\r\n')
      } else if (/^QUIT/i.test(text)) {
        return socket.end('221 bye\r\n')
      }
      socket.write('250 ok\r\n')
    })
  })
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve({ mails, server, port: server.address().port }))
  )
}

async function until(what, check, seconds = 20) {
  let last
  for (let i = 0; i < seconds * 4; i++) {
    try {
      const value = await check()
      if (value) return value
    } catch (error) {
      last = error
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`timed out waiting until ${what}`, { cause: last })
}

const METRICS_TOKEN = 'metrics-token-of-this-check'

/** Only these settings: nothing from a developer's .env or shell */
const settings = values => ({
  PATH: env.PATH,
  HOME: env.HOME,
  ENV_FILE: '/dev/null',
  NODE_ENV: 'test',
  CORS_ORIGIN: '*',
  APP_HOST: '127.0.0.1',
  DB_HOST: pg.host,
  DB_PORT: String(pg.port),
  DB_USERNAME: pg.user,
  DB_PASSWORD: pg.password,
  REDIS_HOST: redisAt.host,
  REDIS_PORT: String(redisAt.port),
  REDIS_DB: String(REDIS_DB),
  REDIS_QUEUE_DB: String(REDIS_QUEUE_DB),
  OBSERVABILITY_TRACING_ENABLED: 'false',
  // This check asks again until something is done, more often on a slow machine
  THROTTLE_LIMIT: '10000',
  METRICS_TOKEN,
  ...values
})

function run(file, variables) {
  const result = spawnSync('node', [file], { cwd: dir, env: variables, encoding: 'utf8' })
  assert.equal(result.status, 0, `${file} failed:\n${result.stdout}${result.stderr}`)
}

function start(name, file, variables, args = []) {
  const log = path.join(dir, `${name}.log`)
  const out = fs.openSync(log, 'w')
  const child = spawn('node', [file, ...args], {
    cwd: dir,
    env: variables,
    stdio: ['ignore', out, out]
  })
  const exited = new Promise(resolve => child.once('exit', code => resolve(code)))
  children.push({ name, child, exited, log })
}

async function call(base, method, url, { token, body, form } = {}) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' })
    },
    body: form ? new URLSearchParams(form) : body && JSON.stringify(body)
  })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : undefined }
}

const ok = message => console.log(`ok  ${message}`)

/** Starts "billing" and the worker of "orders", and lets a job of orders call billing */
async function startCallingServices({ kuybi, admin, serviceEnv }) {
  const addAccount = async name => {
    const added = await call(kuybi, 'POST', '/api/v1/service-accounts', {
      token: admin,
      body: { name }
    })
    assert.equal(added.status, 201, JSON.stringify(added.body))
    return added.body.data.secret
  }
  const secret = await addAccount('orders')
  const strangerSecret = await addAccount('stranger')
  const tokenOf = async (name, client_secret) => {
    const { status, body } = await call(kuybi, 'POST', '/oauth/token', {
      form: {
        grant_type: 'client_credentials',
        client_id: name,
        client_secret,
        audience: 'billing'
      }
    })
    assert.equal(status, 200, JSON.stringify(body))
    return body.access_token
  }

  const port = await freePort()
  const billing = `http://127.0.0.1:${port}`
  const settingsOf = (name, more) => ({
    ...serviceEnv,
    APP_PORT: String(port),
    APP_NAMESPACE: name,
    DB_NAME: databases.calls,
    LOG_DIR: path.join(dir, name),
    SWAGGER_ENABLED: 'false',
    KUYBI_SERVICE_NAME: name,
    ...more
  })
  const ordersEnv = settingsOf('orders', { KUYBI_SERVICE_SECRET: secret, BILLING_URL: billing })
  run(path.join(SERVICE, 'database/scripts/run-migrations.js'), ordersEnv)
  const file = path.join(__dirname, 'lib/calling-services.js')
  start('billing', file, settingsOf('billing', { THROTTLE_LIMIT: '1' }), [SERVICE, 'billing'])
  start('orders-worker', file, ordersEnv, [SERVICE, 'orders'])
  await until('billing is ready', () => fetch(`${billing}/api/health/ready`).then(r => r.ok))

  const queue = new Queue('refunds', {
    connection: { ...redisAt, db: REDIS_QUEUE_DB },
    prefix: 'bull-orders'
  })
  const refund = async amount => {
    const { id } = await queue.add('refund', { amount }, { attempts: 1 })
    const job = await until('the job of orders ends', async () => {
      const found = await queue.getJob(id)
      return found?.finishedOn && found
    })
    assert.equal(job.failedReason, undefined)
    assert.equal(job.returnvalue.status, 201, JSON.stringify(job.returnvalue))
    assert.deepEqual(job.returnvalue.body.data, { caller: 'orders', amount })
  }
  return {
    refund,
    billing,
    token: await tokenOf('orders', secret),
    stranger: await tokenOf('stranger', strangerSecret),
    close: () => queue.close()
  }
}

async function check(admin, redis, cache, mail) {
  for (const name of Object.values(databases)) {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    await admin.query(`CREATE DATABASE "${name}"`)
  }

  const keysFile = path.join(dir, 'keys.json')
  const { privateKey } = require('node:crypto').generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...privateKey.export({ format: 'jwk' }), kid: 'check' }
  fs.writeFileSync(keysFile, JSON.stringify({ keys: [jwk] }), { mode: 0o600 })

  const [kuybiPort, servicePort] = [await freePort(), await freePort()]
  const kuybi = `http://127.0.0.1:${kuybiPort}`
  const service = `http://127.0.0.1:${servicePort}`
  const kuybiEnv = settings({
    APP_PORT: String(kuybiPort),
    DB_NAME: databases.kuybi,
    LOG_DIR: path.join(dir, 'kuybi'),
    JWT_SECRET: 'only-for-this-check-0123456789-abcdef',
    JWT_KEYS_FILE: keysFile,
    JWT_ACTIVE_KEY: 'check',
    ENABLE_BREACH_DETECTION: 'false',
    S3_ACCESS: 'unused',
    S3_SECRET: 'unused',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(mail.port),
    SMTP_REQUIRE_TLS: 'false'
  })
  // No secret of Kuybi here: only its address
  const serviceEnv = settings({
    APP_PORT: String(servicePort),
    DB_NAME: databases.service,
    LOG_DIR: path.join(dir, 'service'),
    KUYBI_URL: kuybi
  })

  run(path.join(KUYBI, 'database/scripts/run-migrations.js'), kuybiEnv)
  run(path.join(KUYBI, 'modules/acl/seeders/seed-acl.js'), kuybiEnv)
  run(path.join(SERVICE, 'database/scripts/run-migrations.js'), serviceEnv)

  // The service first: it must start without Kuybi, and say that it is not ready
  start('service', path.join(SERVICE, 'main.js'), serviceEnv)
  start('service-worker', path.join(SERVICE, 'worker.js'), serviceEnv)
  await until('the service answers', () => fetch(`${service}/api/health/live`).then(r => r.ok))
  assert.equal((await call(service, 'GET', '/api/health/ready')).status, 503)
  ok('the service starts before Kuybi and reports that it is not ready')

  start('kuybi', path.join(KUYBI, 'main.js'), kuybiEnv)
  start('kuybi-worker', path.join(KUYBI, 'worker.js'), kuybiEnv)
  for (const base of [kuybi, service]) {
    await until(`${base} is ready`, () => fetch(`${base}/api/health/ready`).then(r => r.ok))
  }
  ok('both are ready once Kuybi is up')

  for (const base of [kuybi, service]) {
    const headers = { Authorization: `Bearer ${METRICS_TOKEN}` }
    assert.equal((await fetch(`${base}/metrics`)).status, 401)
    assert.match(
      await (await fetch(`${base}/metrics`, { headers })).text(),
      /^http_requests_total/m
    )
  }
  ok('both serve their metrics only to who has the token')

  const email = 'ann@example.com'
  const registered = await call(kuybi, 'POST', '/api/v1/auth/register', {
    body: { email, password: PASSWORD, firstName: 'Ann', lastName: 'Lee' }
  })
  assert.equal(registered.status, 201, JSON.stringify(registered.body))
  await until('the account email arrives', () => mail.mails.some(text => text.includes(email)))
  const root = { email: 'root@example.com', password: PASSWORD }
  const added = await call(kuybi, 'POST', '/api/v1/auth/register', {
    body: { ...root, firstName: 'Root', lastName: 'Lee' }
  })
  assert.equal(added.status, 201, JSON.stringify(added.body))
  ok("Kuybi's worker sent the account email")

  const kuybiDb = new Client({ ...pg, database: databases.kuybi })
  await kuybiDb.connect()
  await kuybiDb.query('UPDATE users SET "isEmailVerified" = true, "isActive" = true')
  const made = await kuybiDb.query(
    `INSERT INTO user_roles ("userId", "roleId")
     SELECT u.id, r.id FROM users u, roles r WHERE u.email = $1 AND r.name = 'super-admin'`,
    [root.email]
  )
  assert.equal(made.rowCount, 1)
  await kuybiDb.end()

  const signedIn = await call(kuybi, 'POST', '/api/v1/auth/login', {
    body: { email, password: PASSWORD }
  })
  assert.equal(signedIn.status, 201, JSON.stringify(signedIn.body))
  const { accessToken: token, refreshToken } = signedIn.body.data
  assert.equal((await call(kuybi, 'GET', '/api/v1/auth/session/check', { token })).status, 204)
  const notes = '/api/v1/notes'
  const write = async () => {
    const note = await call(service, 'POST', notes, { token, body: { title: 'A', body: 'b c d' } })
    assert.equal(note.status, 201, JSON.stringify(note.body))
    return note.body.data.id
  }
  const [first, second] = [await write(), await write()]
  assert.equal((await call(service, 'GET', notes)).status, 401)
  ok('one sign-in is accepted by both')

  const read = id => call(service, 'GET', `${notes}/${id}`, { token })
  await until('the words are counted', async () => (await read(first)).body.data.wordCount === 3)
  ok("the service's worker did its job")

  const keys = await redis.keys('*')
  const queue = (prefix, name) => keys.some(key => key.startsWith(`${prefix}:${name}:`))
  assert(queue(`bull-${NAME}`, 'notes-queue') && queue('bull', 'email-queue'))
  assert(!queue('bull', 'notes-queue') && !queue(`bull-${NAME}`, 'email-queue'))
  const cached = await cache.keys('*')
  const owned = (app, what) => cached.some(key => key.startsWith(`${app}:${what}`))
  assert(owned('kuybi', 'session:') && owned(NAME, 'note:'))
  assert(owned('kuybi', 'throttle:') && owned(NAME, 'throttle:'))
  assert.deepEqual(
    cached.filter(key => !['kuybi', NAME].includes(key.split(':')[0])),
    []
  )
  assert(!owned('kuybi', 'note:') && !owned(NAME, 'session:'))
  ok('each keeps its jobs, cache and rate limits to itself on the shared Redis')

  const serviceDb = new Client({ ...pg, database: databases.service })
  await serviceDb.connect()
  const { rows } = await serviceDb.query(
    `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public'`
  )
  await serviceDb.end()
  assert.deepEqual(rows.map(row => row.name).sort(), [
    'idempotency_keys',
    'migrations',
    'notes',
    'outbox_messages'
  ])
  ok("the service's database holds only its own tables")

  const rootIn = await call(kuybi, 'POST', '/api/v1/auth/login', { body: root })
  assert.equal(rootIn.status, 201, JSON.stringify(rootIn.body))
  const calls = await startCallingServices({
    kuybi,
    admin: rootIn.body.data.accessToken,
    serviceEnv
  })
  await calls.refund(5)
  await calls.refund(6)
  ok('a job of one service calls another, which knows the caller')

  const refundAs = who =>
    call(calls.billing, 'POST', '/api/v1/refunds', { token: who, body: { amount: 1 } })
  assert.equal((await refundAs(calls.token)).status, 201)
  assert.equal((await refundAs(calls.stranger)).status, 403)
  assert.equal((await refundAs(token)).status, 401)
  assert.equal((await call(service, 'GET', notes, { token: calls.token })).status, 401)
  assert.equal(
    (await call(kuybi, 'GET', '/api/v1/auth/session/check', { token: calls.token })).status,
    401
  )
  ok('it refuses other services and people; the token opens nothing else')

  const remove = id => call(service, 'DELETE', `${notes}/${id}`, { token })
  assert.equal((await remove(first)).status, 204)
  const out = await call(kuybi, 'POST', '/api/v1/auth/logout', { token, body: { refreshToken } })
  assert.equal(out.status, 201, JSON.stringify(out.body))
  const refused = await remove(second)
  assert.equal(refused.status, 401)
  assert.equal(refused.body.code, 'AUTH_SESSION_ENDED')
  assert.equal((await read(second)).status, 200)
  ok('after a sign-out a sensitive action is refused at once; the rest waits for expiry')

  const stopped = children.filter(({ name }) => name.startsWith('kuybi'))
  stopped.forEach(({ child }) => child.kill('SIGTERM'))
  for (const { name, exited } of stopped) assert.equal(await exited, 0, `${name} exit code`)
  assert.equal((await read(second)).status, 200)
  assert.equal((await remove(second)).status, 503)
  ok('without Kuybi the service keeps working, except for sensitive actions')
  await calls.refund(7)
  await calls.close()
  ok('without Kuybi services still call each other')

  const rest = children.filter(item => !stopped.includes(item))
  rest.forEach(({ child }) => child.kill('SIGTERM'))
  for (const { name, exited } of rest) assert.equal(await exited, 0, `${name} exit code`)
  ok('all six processes stop cleanly')
}

async function main() {
  const redis = new Redis({ ...redisAt, db: REDIS_QUEUE_DB })
  const cache = new Redis({ ...redisAt, db: REDIS_DB })
  if ((await redis.dbsize()) + (await cache.dbsize()) > 0) {
    throw new Error(`Redis databases ${REDIS_DB} and ${REDIS_QUEUE_DB} must be empty`)
  }
  const admin = new Client({ ...pg, database: env.TEST_DB_NAME || 'postgres' })
  await admin.connect()
  const mail = await mailbox()
  try {
    await check(admin, redis, cache, mail)
  } catch (error) {
    for (const { name, log } of children) {
      console.error(`--- ${name}\n${fs.readFileSync(log, 'utf8').slice(-3000)}`)
    }
    for (const app of ['kuybi', 'service', 'billing', 'orders']) {
      const file = path.join(dir, app, 'error.log')
      if (fs.existsSync(file)) {
        console.error(`--- ${app} errors\n${fs.readFileSync(file, 'utf8').slice(-3000)}`)
      }
    }
    throw error
  } finally {
    for (const { child } of children) child.kill('SIGKILL')
    await Promise.all(children.map(({ exited }) => exited))
    // Both were empty before
    await redis.flushdb()
    await cache.flushdb()
    redis.disconnect()
    cache.disconnect()
    for (const name of Object.values(databases)) {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    }
    await admin.end()
    mail.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
