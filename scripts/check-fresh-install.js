#!/usr/bin/env node
/**
 * Does what the README's quick start says, on a fresh clone, and checks that it works:
 * containers, migrations, seeds, the API, and the first published story. Then checks that
 * /api/health needs S3 only once S3 is set up.
 *
 * Usage: npm run check:fresh-install     (needs Docker, jq, and `npm ci` done here)
 *
 * It tests the last commit, not uncommitted changes. The clone, the containers and their
 * data are temporary and are removed at the end. A default port that is taken is replaced.
 */
const { spawn, spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuybi-fresh-'))
const clone = path.join(dir, 'kuybi')
const log = path.join(dir, 'api.log')
const ok = message => console.log(`ok  ${message}`)

/** Only these: a quick start must not depend on the shell or .env of whoever runs this */
const env = {
  COMPOSE_PROJECT_NAME: path.basename(dir).toLowerCase(),
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => /^(PATH|HOME|DOCKER_\w+)$/.test(key))
  )
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: clone, env, encoding: 'utf8', ...options })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ?? ''}`
  assert.equal(result.status, 0, `${[command, ...args].join(' ')} failed:\n${output}`)
  return result.stdout
}

/** The commands of the quick start: how to install, and how to publish the first story */
function quickStart() {
  const readme = fs.readFileSync(path.join(clone, 'README.md'), 'utf8')
  const section = readme.split(/^## /m).find(text => text.startsWith('Quick start'))
  const [install, firstStory] = [...section.matchAll(/^```bash\n([\s\S]*?)^```/gm)].map(m => m[1])
  const commands = install
    .split('\n')
    .map(line => line.replace(/\s+#.*/, '').trim())
    .filter(Boolean)

  // Done differently here: this clone, the packages that are installed, the built API
  for (const start of ['git clone ', 'npm ci', 'npm run start:dev']) {
    const index = commands.findIndex(command => command.startsWith(start))
    assert.notEqual(index, -1, `the quick start has no "${start}": update this check`)
    commands.splice(index, 1)
  }
  return { commands, firstStory }
}

const isTaken = port =>
  new Promise(resolve => {
    const socket = net.connect(port, '127.0.0.1')
    socket.once('error', () => resolve(false))
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
  })

const freePort = () =>
  new Promise(resolve => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/** Variables win over .env, for Kuybi and for Docker Compose */
async function replaceTakenPorts() {
  const example = fs.readFileSync(path.join(clone, '.env.example'), 'utf8')
  const ports = {}
  for (const name of ['APP_PORT', 'DB_PORT', 'REDIS_PORT']) {
    ports[name] = Number(new RegExp(`^${name}=(\\d+)`, 'm').exec(example)[1])
    if (await isTaken(ports[name])) {
      const free = await freePort()
      console.log(`    ${name}: ${ports[name]} is taken, using ${free}`)
      ports[name] = free
      env[name] = String(free)
    }
  }
  return ports
}

let api
/** Runs `check` against the built API, then stops it */
async function withApi(base, variables, check) {
  const out = fs.openSync(log, 'a')
  api = spawn('node', ['dist/main.js'], {
    cwd: clone,
    env: { ...env, ...variables },
    stdio: ['ignore', out, out]
  })
  const exited = new Promise(resolve => api.once('exit', resolve))
  const deadline = Date.now() + 30_000
  while (!(await fetch(`${base}/api/health/ready`).catch(() => undefined))?.ok) {
    assert.equal(api.exitCode, null, 'the API stopped')
    assert(Date.now() < deadline, 'the API is not ready after 30 seconds')
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  await check()
  api.kill('SIGTERM')
  assert.equal(await exited, 0, 'exit code of the API')
}

async function check() {
  run('git', ['clone', '--quiet', ROOT, clone], { cwd: ROOT })
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(clone, 'node_modules'))
  const { commands, firstStory } = quickStart()
  const ports = await replaceTakenPorts()
  const base = `http://127.0.0.1:${ports.APP_PORT}`

  for (const command of commands) {
    run('bash', ['-c', command])
    ok(command)
  }
  run('npm', ['run', 'build'])

  await withApi(base, {}, async () => {
    const health = await fetch(`${base}/api/health`)
    assert.equal(health.status, 200, await health.text())
    ok('the API starts, and /api/health is fine without S3')

    const script = firstStory.replaceAll('localhost:4040', `127.0.0.1:${ports.APP_PORT}`)
    const output = run('bash', ['-euo', 'pipefail', '-c', script])
    assert(output.trimEnd().endsWith('"Hello, Kuybi"'), output)
    ok('the first story is published and can be read without signing in')
  })

  // Set up, but nothing answers there
  const s3 = {
    S3_BUCKET: 'fresh-install',
    S3_ACCESS_KEY_ID: 'fresh-install',
    S3_SECRET_ACCESS_KEY: 'fresh-install',
    AWS_ENDPOINT_URL_S3: `http://127.0.0.1:${await freePort()}`
  }
  await withApi(base, s3, async () => {
    const health = await fetch(`${base}/api/health`)
    const text = await health.text()
    assert.equal(health.status, 503, text)
    assert.match(text, /"s3":\{[^}]*"status":"down"/)
    ok('/api/health reports S3 once it is set up and does not answer')
  })
}

check()
  .catch(error => {
    console.error(error)
    if (fs.existsSync(log)) console.error(fs.readFileSync(log, 'utf8').slice(-5000))
    process.exitCode = 1
  })
  .finally(() => {
    if (api?.exitCode === null) api.kill('SIGKILL')
    // Only this project's containers and volumes: COMPOSE_PROJECT_NAME is unique
    if (fs.existsSync(path.join(clone, 'docker-compose.yml'))) {
      spawnSync('docker', ['compose', 'down', '--volumes'], { cwd: clone, env, stdio: 'ignore' })
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
