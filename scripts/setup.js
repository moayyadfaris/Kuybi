#!/usr/bin/env node
/**
 * Prepares a clone for local development: .env, containers, tables, roles and an admin.
 *
 *   npm run setup [-- --no-docker]
 *
 * Every step first looks at what is there, so it can run again at any time, also after it
 * was interrupted. It never changes an existing .env and works on local servers only.
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { UserError } = require('./lib/user-error')

const ROOT = path.resolve(__dirname, '..')

async function step(label, work) {
  process.stdout.write(`${label} ... `)
  try {
    console.log((await work()) ?? 'done')
  } catch (error) {
    console.log('failed')
    throw error
  }
}

/** Always .env, the file that Docker Compose reads too */
function npmRun(script, ...args) {
  const { status, signal, stdout, stderr } = spawnSync('npm', ['run', script, '--', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ENV_FILE: '.env' },
    maxBuffer: 64 * 1024 * 1024
  })
  if (signal) throw new UserError(`Interrupted. Run npm run setup again to continue.`)
  if (status !== 0) {
    const output = `${stdout}${stderr}`.trim().split('\n').slice(-25).join('\n')
    throw new UserError(`npm run ${script} failed:\n\n${output}`)
  }
}

function checkNode() {
  const wanted = fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim()
  const [major] = process.versions.node.split('.')
  if (major !== wanted) {
    throw new UserError(
      `Kuybi needs Node.js ${wanted}, and this is ${process.versions.node}. With nvm: nvm install && nvm use`
    )
  }
  if (!fs.existsSync(path.join(ROOT, 'node_modules/dotenv'))) {
    throw new UserError('The packages are not installed. Run npm ci first.')
  }
  return process.versions.node
}

/**
 * Ports that another program holds. A new .env gets free ones instead; an existing .env
 * belongs to its owner, and so does a variable of the shell.
 */
async function replaceTakenPorts(local, settings, isNew) {
  const ports = {}
  for (const server of local.SERVERS) {
    const port = settings[server.port]
    if (local.isPublishedByUs(ROOT, server, port) || !(await local.isTaken(port))) continue
    if (!isNew || process.env[server.port] !== undefined) {
      const place = process.env[server.port] === undefined ? 'in .env' : 'in your shell'
      throw new UserError(
        `Port ${port}, meant for ${server.name}, is used by another program.\n` +
          `Stop that program, or set ${server.port} ${place} to a free port, such as ${await local.nextFreePort(port)}.`
      )
    }
    ports[server.port] = await local.nextFreePort(port, Object.values(ports))
  }
  return ports
}

async function setup(argv) {
  let useDocker
  try {
    useDocker = !parseArgs({ args: argv, options: { 'no-docker': { type: 'boolean' } } }).values[
      'no-docker'
    ]
  } catch (error) {
    throw new UserError(`${error.message}\nUsage: npm run setup [-- --no-docker]`)
  }

  await step('Node.js', checkNode)
  // Needs the packages that were just checked
  const local = require('./lib/local-environment')

  const existing = local.readEnvFile(ROOT)
  const example = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8')
  let settings = local.settingsFrom(existing ?? example)
  local.assertLocal(settings)
  if (useDocker) await step('Docker', () => local.assertDocker(ROOT))

  await step('Settings (.env)', async () => {
    const ports = useDocker ? await replaceTakenPorts(local, settings, existing === undefined) : {}
    if (existing !== undefined) return 'kept as it is'
    const content = local.newEnvFile(example, ports)
    // wx: never over a file that appeared meanwhile
    fs.writeFileSync(path.join(ROOT, '.env'), content, { flag: 'wx', mode: 0o600 })
    settings = local.settingsFrom(content)
    const changes = Object.entries(ports).map(([name, port]) => `${name}=${port}`)
    return changes.length
      ? `created, with ${changes.join(' and ')}: the usual port is taken`
      : 'created'
  })

  if (useDocker) {
    await step('PostgreSQL and Redis', () => {
      const { status, stderr } = local.compose(ROOT, 'up', '-d', '--wait')
      if (status !== 0) throw new UserError(`docker compose up failed:\n\n${stderr.trim()}`)
      return 'running'
    })
    await local.assertOurServers(ROOT, settings)
  } else {
    await step('Redis', async () => void (await local.redisRunId(settings)))
  }

  const count = table =>
    local.withDatabase(settings, async query => {
      const [{ found }] = await query(`SELECT to_regclass('public.${table}') IS NOT NULL AS found`)
      return found ? (await query(`SELECT count(*)::int AS n FROM ${table}`))[0].n : 0
    })

  await step('Tables', async () => {
    const before = await count('migrations')
    npmRun('migration:run')
    const applied = (await count('migrations')) - before
    return applied ? `${applied} migrations applied` : 'up to date'
  })
  await step('Roles and permissions', () => npmRun('db:seed:acl'))
  await step('Countries', () => npmRun('db:seed:countries', '--keep'))
  let adminCreated = false
  await step('Admin', async () => {
    if (await count('users')) return 'not needed: there are users already'
    npmRun('db:seed:users')
    adminCreated = true
  })

  const url = `http://localhost:${settings.APP_PORT}`
  console.log(`
Ready. Start the API and, in a second terminal, the worker:

  npm run start:dev            ${url}/api/docs
  npm run start:worker:dev     sends email and processes images`)
  if (adminCreated) {
    const password = settings.SEED_ADMIN_PASSWORD ? 'your SEED_ADMIN_PASSWORD' : 'Admin@123'
    console.log(`
Sign in as admin@kuybi.dev with ${password}.`)
    if (!settings.SEED_ADMIN_PASSWORD) {
      console.log('Everyone knows this password: change it before others can reach your server.')
    }
  }
  if (await local.isTaken(settings.APP_PORT)) {
    console.log(`
Note: something already answers on port ${settings.APP_PORT}. If it is not Kuybi, set APP_PORT in .env.`)
  }
}

setup(process.argv.slice(2)).catch(error => {
  console.error(`\n${error instanceof UserError ? error.message : error.stack}`)
  process.exitCode = 1
})
