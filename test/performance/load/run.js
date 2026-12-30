#!/usr/bin/env node
/**
 * Load test of Kuybi and Kuybi Service in containers (needs Docker, nothing else):
 *
 *   npm run perf:load                                  about two minutes
 *   npm run perf:load -- --rounds 3 --seconds 10       for numbers to publish
 *   options: --copies 1,4  --connections 32  --only sign-in,profile  --out results.json
 *
 * Every round measures every scenario once; the result is the median round. Each copy of
 * an application gets one CPU (compose.yml). See README.md for how to read the numbers.
 */
const { execFile, execFileSync, spawn } = require('node:child_process')
const { generateKeyPairSync, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs, promisify } = require('node:util')

const ROOT = path.resolve(__dirname, '../../..')
const COMPOSE = path.join(__dirname, 'compose.yml')
const WARMUP = 2
const SCENARIOS = {
  'sign-in': 'Sign in (bcrypt cost 12)',
  profile: 'Kuybi: read your own profile',
  'session-check': 'Kuybi: session check for a service',
  'public-list': 'Kuybi: public list of 20 stories',
  'note-read': 'Service: read a note, token checked locally',
  'note-read-after-asking': 'Service: the same, asking Kuybi about the session first',
  'note-write': 'Service: create a note and its background job'
}

const { values: options } = parseArgs({
  options: {
    rounds: { type: 'string', default: '1' },
    seconds: { type: 'string', default: '4' },
    connections: { type: 'string', default: '32' },
    copies: { type: 'string', default: '1,4' },
    only: { type: 'string', default: Object.keys(SCENARIOS).join(',') },
    out: { type: 'string' }
  }
})
const scenarios = options.only.split(',')
const unknown = scenarios.find(name => !SCENARIOS[name])
if (unknown) throw new Error(`Unknown scenario: ${unknown}`)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuybi-load-'))
const env = {
  ...process.env,
  LOAD_DIR: dir,
  LOAD_PASSWORD: randomBytes(24).toString('hex'),
  LOAD_SECRET: randomBytes(32).toString('hex')
}
const run = promisify(execFile)

/** Never waits for ever: a command that hangs fails the run */
const docker = async (args, { input, timeout = 60_000, onStderr } = {}) => {
  const promise = run('docker', args, { env, timeout, maxBuffer: 64 * 1024 * 1024 })
  promise.child.stdin.end(input)
  if (onStderr) promise.child.stderr.once('data', onStderr)
  return (await promise).stdout.trim()
}
const compose = (...args) => docker(['compose', '-f', COMPOSE, ...args], { timeout: 180_000 })
const container = name => `kuybi-load-${name}-1`
const sql = (database, file, ...variables) =>
  docker(
    [
      'exec',
      '-i',
      container('postgres'),
      'psql',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
      ...variables
    ].concat(['-U', 'load', database]),
    { input: file, timeout: 180_000 }
  )

function checkMachine() {
  const busy = os.loadavg()[0] / os.availableParallelism()
  if (busy > 0.8) {
    throw new Error(
      `This computer is busy (load ${os.loadavg()[0].toFixed(0)}): the numbers would mean nothing`
    )
  }
}

async function prepare() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...privateKey.export({ format: 'jwk' }), kid: 'load' }
  // Read by the container's user; the folder is removed at the end
  fs.writeFileSync(path.join(dir, 'keys.json'), JSON.stringify({ keys: [jwk] }))

  console.log('Building the image and filling the databases...')
  await docker(['build', '-q', '-t', 'kuybi:load-test', ROOT], { timeout: 900_000 })
  await compose('up', '-d', '--wait', 'postgres', 'redis', 'loader')
  await docker(['exec', container('postgres'), 'createdb', '-U', 'load', 'kuybi_service'])
  await compose('run', '--rm', '-T', 'kuybi', 'node', 'dist/database/scripts/run-migrations.js')
  await compose('run', '--rm', '-T', 'kuybi', 'node', 'dist/modules/acl/seeders/seed-acl.js')
  const migrate = 'dist/service/database/scripts/run-migrations.js'
  await compose('run', '--rm', '-T', 'service', 'node', migrate)
  const hash = await compose(
    ...['run', '--rm', '-T', 'kuybi', 'node', '-e'],
    "require('bcrypt').hash('Load-Test-Passw0rd!', 12).then(hash => console.log(hash))"
  )
  const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8')
  await sql('kuybi', read('seed.sql'), '-v', `hash=${hash}`)
  await sql('kuybi_service', read('seed-service.sql'))
}

/** CPU of each application while the test runs, in CPUs, to see what is full */
async function cpuUse() {
  const lines = await docker(['stats', '--no-stream', '--format', '{{.Name}} {{.CPUPerc}}'])
  const use = {}
  for (const line of lines.split('\n').filter(entry => entry.startsWith('kuybi-load-'))) {
    const [, name, cpu] = line.match(/^kuybi-load-(.+)-\d+ ([\d.]+)%$/)
    use[name] = Math.round(((use[name] ?? 0) + Number(cpu) / 100) * 100) / 100
  }
  return use
}

async function measure(scenario, seconds) {
  const input = { scenario, connections: Number(options.connections), warmup: WARMUP, seconds }
  let cpu
  const output = await docker(
    ['exec', container('loader'), 'node', '/loader.js', JSON.stringify(input)],
    {
      timeout: (WARMUP + seconds + 60) * 1000,
      onStderr: () => {
        cpu = new Promise(resolve => setTimeout(resolve, WARMUP * 1000)).then(cpuUse)
        cpu.catch(() => {}) // reported below
      }
    }
  )
  return { ...JSON.parse(output), cpu: await cpu }
}

/** Seconds the worker needs to finish what the test left behind */
async function drain() {
  const start = Date.now()
  for (;;) {
    const left = Number(
      await sql('kuybi_service', 'SELECT count(*) FROM notes WHERE "wordCount" IS NULL')
    )
    if (left === 0) return (Date.now() - start) / 1000
    if (Date.now() - start > 300_000) throw new Error(`${left} jobs were not done in 5 minutes`)
    await new Promise(resolve => setTimeout(resolve, 500))
  }
}

const median = (rounds, value) =>
  [...rounds].sort((a, b) => value(a) - value(b))[Math.floor(rounds.length / 2)]

async function main() {
  await prepare()
  const results = []
  for (const copies of options.copies.split(',').map(Number)) {
    const scale = ['--scale', `kuybi=${copies}`, '--scale', `service=${copies}`]
    await compose('up', '-d', '--wait', ...scale)
    const rounds = Object.fromEntries(scenarios.map(name => [name, []]))
    for (let round = 0; round < Number(options.rounds); round++) {
      for (const scenario of scenarios) {
        const result = await measure(scenario, Number(options.seconds))
        if (scenario === 'note-write') result.drainSeconds = await drain()
        rounds[scenario].push(result)
      }
    }
    for (const scenario of scenarios) {
      const all = rounds[scenario]
      const rates = all.map(({ perSecond }) => Math.round(perSecond))
      const middle = median(all, ({ perSecond }) => perSecond)
      const errors = all.reduce(
        (sum, { errors: e }) => sum + Object.values(e).reduce((a, b) => a + b, 0),
        0
      )
      results.push({
        scenario,
        ...middle,
        copies,
        rates,
        errors,
        errorKinds: all.map(r => r.errors)
      })
      const ms = value => (value === null ? '-' : `${value.toFixed(1)} ms`)
      console.log(
        [
          `${copies} x`,
          SCENARIOS[scenario].padEnd(58),
          `${Math.round(middle.perSecond)}/s`.padStart(8),
          `p50 ${ms(middle.p50)}`.padStart(13),
          `p95 ${ms(middle.p95)}`.padStart(14),
          `p99 ${ms(middle.p99)}`.padStart(14),
          `errors ${errors}`,
          `rounds ${rates.join('/')}`
        ].join('  ')
      )
      console.log(
        `       CPUs: ${Object.entries(middle.cpu)
          .map(([n, c]) => `${n} ${c}`)
          .join(', ')}`
      )
    }
  }
  if (options.out) {
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
    const about = {
      date: new Date().toISOString().slice(0, 10),
      commit: git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain', 'src') && '+'),
      cpu: os.cpus()[0].model,
      options
    }
    fs.writeFileSync(options.out, `${JSON.stringify({ about, results }, null, 2)}\n`)
  }
  if (results.some(({ errors }) => errors > 0)) process.exitCode = 1
}

// Before anything is started, so that there is nothing to clean up
checkMachine()

// A laptop that falls asleep would spoil the measurement
// (unref: it waits for this process, so this process must not wait for it)
if (process.platform === 'darwin') {
  spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).unref()
}

main()
  .catch(async error => {
    console.error(error)
    const logs = await compose('logs', '--tail', '15', 'kuybi', 'service').catch(() => '')
    console.error(logs.slice(-4000))
    process.exitCode = 1
  })
  .finally(async () => {
    await compose('down', '-v', '--timeout', '5').catch(error => console.error(error))
    fs.rmSync(dir, { recursive: true, force: true })
  })
