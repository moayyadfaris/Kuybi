import { parse } from 'dotenv'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../../..')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const local = require(join(ROOT, 'scripts/lib/local-environment.js'))
const example = readFileSync(join(ROOT, '.env.example'), 'utf8')

/** Setup writes to the database it finds, so these decide what it may touch */
describe('setup: the settings', () => {
  const refusal = (file: string, shell = {}) => {
    try {
      local.assertLocal(local.settingsFrom(file, shell))
      return ''
    } catch (error) {
      return (error as Error).message
    }
  }

  it('accepts the example settings, and an empty file', () => {
    expect(refusal(example)).toBe('')
    expect(refusal('')).toBe('')
  })

  it.each([
    ['a database elsewhere', 'DB_HOST=db.internal', {}, 'DB_HOST is "db.internal"'],
    ['a Redis elsewhere', 'REDIS_HOST=10.0.0.5', {}, 'REDIS_HOST is "10.0.0.5"'],
    ['a deployed environment', 'NODE_ENV=production', {}, 'NODE_ENV is "production"'],
    // The shell wins over .env in Kuybi, so it does here too
    ['a host from the shell', 'DB_HOST=localhost', { DB_HOST: 'db.internal' }, 'DB_HOST is']
  ])('refuses %s', (_case, file, shell, message) => {
    expect(refusal(file, shell)).toContain(message)
  })
})

describe('setup: a new .env', () => {
  it('is the example, with a random secret and the given ports', () => {
    const created = local.newEnvFile(example, { DB_PORT: 5433 })
    const { JWT_SECRET, ...values } = parse(created)
    const { JWT_SECRET: _placeholder, ...expected } = parse(example)
    expect(values).toEqual({ ...expected, DB_PORT: '5433' })
    expect(JWT_SECRET.length).toBeGreaterThanOrEqual(32)
    expect(parse(local.newEnvFile(example)).JWT_SECRET).not.toBe(JWT_SECRET)
  })
})

describe('setup: ports', () => {
  let server: Server
  let port: number
  beforeEach(async () => {
    server = createServer()
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    port = (server.address() as { port: number }).port
  })
  afterEach(() => new Promise(done => server.close(done)))

  it('notices a program that listens on 127.0.0.1 only', async () => {
    await expect(local.isTaken(port)).resolves.toBe(true)
  })

  it('looks for the next free port, except the ones just given away', async () => {
    const next = await local.nextFreePort(port)
    expect(next).toBeGreaterThan(port)
    expect(await local.nextFreePort(port, [next])).toBeGreaterThan(next)
  })
})
