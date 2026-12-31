/**
 * What setup.js and doctor.js need to know about this computer: the settings in use, the ports, and
 * whether the servers that answer are the containers of this clone.
 */
const { spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const dotenv = require('dotenv')
const Redis = require('ioredis')
const { Client } = require('pg')
const { UserError } = require('./user-error')

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1']
const LOCAL_ENVIRONMENTS = ['development', 'test']

/** The containers of docker-compose.yml, and the variable that holds the port of each */
const SERVERS = [
  { service: 'postgres', name: 'PostgreSQL', port: 'DB_PORT', inside: 5432 },
  { service: 'redis', name: 'Redis', port: 'REDIS_PORT', inside: 6379 }
]

/** The values Kuybi would use: a variable of the shell wins over the file */
function settingsFrom(envText, shell = process.env) {
  const values = { ...dotenv.parse(envText) }
  for (const [name, value] of Object.entries(shell)) if (value !== undefined) values[name] = value
  return {
    ...values,
    NODE_ENV: values.NODE_ENV || 'development',
    APP_PORT: Number(values.APP_PORT || 4040),
    DB_HOST: values.DB_HOST || 'localhost',
    DB_PORT: Number(values.DB_PORT || 5432),
    DB_USERNAME: values.DB_USERNAME || 'postgres',
    DB_PASSWORD: values.DB_PASSWORD || 'postgres',
    DB_NAME: values.DB_NAME || 'kuybi',
    REDIS_HOST: values.REDIS_HOST || 'localhost',
    REDIS_PORT: Number(values.REDIS_PORT || 6379)
  }
}

const isLocalHost = host => LOCAL_HOSTS.includes(host)

/** Setup writes to the database, so it works on this computer only */
function assertLocal(settings) {
  const problems = []
  if (!LOCAL_ENVIRONMENTS.includes(settings.NODE_ENV)) {
    problems.push(`NODE_ENV is "${settings.NODE_ENV}", not development or test`)
  }
  for (const name of ['DB_HOST', 'REDIS_HOST']) {
    if (!isLocalHost(settings[name])) {
      problems.push(`${name} is "${settings[name]}", which is not this computer`)
    }
  }
  if (problems.length) {
    throw new UserError(
      `Setup is for local development only, and changed nothing:\n- ${problems.join('\n- ')}\n` +
        'The values come from .env, or from variables of your shell, which win over it.'
    )
  }
}

/** .env.example with a secret of its own, and other ports where the usual ones are taken */
function newEnvFile(example, ports = {}) {
  const values = { JWT_SECRET: randomBytes(48).toString('base64url'), ...ports }
  return Object.entries(values).reduce((text, [name, value]) => {
    const line = new RegExp(`^${name}=.*$`, 'm')
    if (!line.test(text)) throw new Error(`.env.example has no ${name}`)
    return text.replace(line, `${name}=${value}`)
  }, example)
}

const answers = (host, port) =>
  new Promise(resolve => {
    const socket = net.connect({ host, port })
    const done = result => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(2000, () => done(true))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })

/**
 * Both addresses count. Docker can publish a port that another program holds on one of
 * them: it starts without an error, and "localhost" may then reach either server.
 */
const isTaken = async port =>
  (await Promise.all(['127.0.0.1', '::1'].map(host => answers(host, port)))).some(Boolean)

async function nextFreePort(port, except = []) {
  for (let next = port + 1; next <= 65535; next++) {
    if (!except.includes(next) && !(await isTaken(next))) return next
  }
  throw new UserError(`No free port above ${port}`)
}

const compose = (root, ...args) =>
  spawnSync('docker', ['compose', ...args], { cwd: root, encoding: 'utf8' })

/** Undefined, or what is missing */
function dockerProblem(root) {
  if (compose(root, 'version').status !== 0) {
    return 'Docker with Compose is not installed. Install it'
  }
  if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
    return 'Docker is not running. Start it and try again'
  }
}

function assertDocker(root) {
  const problem = dockerProblem(root)
  if (problem) {
    throw new UserError(
      `${problem}, or use your own PostgreSQL and Redis: npm run setup -- --no-docker`
    )
  }
}

/** A new PostgreSQL container restarts once while it is being set up */
const isStarting = error => ['ECONNREFUSED', 'ECONNRESET', '57P03'].includes(error.code)

async function withDatabase(settings, work, retryUntil = 0) {
  const client = new Client({
    host: settings.DB_HOST,
    port: settings.DB_PORT,
    user: settings.DB_USERNAME,
    password: settings.DB_PASSWORD,
    database: settings.DB_NAME,
    connectionTimeoutMillis: 5000
  })
  try {
    await client.connect()
  } catch (error) {
    if (Date.now() < retryUntil && isStarting(error)) {
      await new Promise(resolve => setTimeout(resolve, 500))
      return withDatabase(settings, work, retryUntil)
    }
    throw new UserError(
      `PostgreSQL on ${settings.DB_HOST}:${settings.DB_PORT} cannot be used: ${error.message || error.code}\n` +
        'Check the DB_ settings in .env.'
    )
  }
  try {
    return await work(async sql => (await client.query(sql)).rows)
  } finally {
    await client.end()
  }
}

/** A random id of the running Redis server */
async function redisRunId(settings) {
  const redis = new Redis({
    host: settings.REDIS_HOST,
    port: settings.REDIS_PORT,
    password: settings.REDIS_PASSWORD || undefined,
    lazyConnect: true,
    connectTimeout: 5000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null
  })
  // The failed command below says it too
  redis.on('error', () => undefined)
  try {
    await redis.connect()
    return runIdIn(await redis.info('server'))
  } catch (error) {
    throw new UserError(
      `Redis on ${settings.REDIS_HOST}:${settings.REDIS_PORT} cannot be used: ${error.message}\n` +
        'Check the REDIS_ settings in .env.'
    )
  } finally {
    redis.disconnect()
  }
}

const runIdIn = info => /^run_id:(\w+)/m.exec(info)?.[1]
const SYSTEM_ID = 'SELECT system_identifier::text AS id FROM pg_control_system()'

/**
 * Asks a server who it is, through its port and inside its container. Different answers
 * mean that another program holds the port, and its data is not ours to change.
 */
async function isOurs(root, server, settings, retryUntil) {
  if (server.service === 'redis') {
    const inside = compose(root, 'exec', '-T', 'redis', 'redis-cli', 'info', 'server').stdout
    return (await redisRunId(settings)) === runIdIn(inside)
  }
  const throughPort = await withDatabase(
    settings,
    async query => (await query(SYSTEM_ID))[0].id,
    retryUntil
  )
  const psql = ['psql', '-U', settings.DB_USERNAME, '-d', settings.DB_NAME, '-tAc', SYSTEM_ID]
  return throughPort === compose(root, 'exec', '-T', 'postgres', ...psql).stdout.trim()
}

async function assertOurServers(root, settings) {
  for (const server of SERVERS) {
    if (!(await isOurs(root, server, settings, Date.now() + 15_000))) {
      throw new UserError(
        `Another ${server.name} answers on port ${settings[server.port]}, not the container of this clone.\n` +
          `Its data was not touched. Stop it, or set ${server.port} in .env to a free port.`
      )
    }
  }
}

/** The port that the running container of this clone publishes, if there is one */
function publishedPort(root, server) {
  const { status, stdout } = compose(root, 'port', server.service, String(server.inside))
  return status === 0 ? Number(/:(\d+)\s*$/.exec(stdout)?.[1]) || undefined : undefined
}

const readEnvFile = root => {
  const file = path.join(root, '.env')
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined
}

module.exports = {
  SERVERS,
  assertDocker,
  assertLocal,
  assertOurServers,
  compose,
  dockerProblem,
  isLocalHost,
  isOurs,
  isTaken,
  newEnvFile,
  nextFreePort,
  publishedPort,
  readEnvFile,
  redisRunId,
  settingsFrom,
  withDatabase
}
