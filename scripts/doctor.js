#!/usr/bin/env node
/**
 * Says what is wrong with this clone and how to fix it: npm run doctor
 *
 * It changes nothing and prints no secrets. It runs every check that the ones before it
 * allow, and exits with 1 when something must be fixed.
 */
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { nodeProblem, outdatedPackages } = require('./lib/installation')

const ROOT = path.resolve(__dirname, '..')

let mustFix = 0
const say = (mark, text) => console.log(`${mark.padEnd(5)}${text.replaceAll('\n', '\n     ')}`)
const ok = text => say('ok', text)
/** Works without it, but the reader should know */
const note = text => say('note', text)
const warn = text => say('warn', text)
const fix = (text, todo) => {
  mustFix++
  say('FIX', `${text}\n-> ${todo}`)
}

function checkInstallation() {
  const problem = nodeProblem(ROOT)
  if (problem) {
    const [text, todo] = problem.split('. With nvm: ')
    fix(text, todo)
  } else ok(`Node.js ${process.versions.node}`)

  const outdated = outdatedPackages(ROOT)
  if (!outdated.length) return ok('Packages match package-lock.json')
  const some = outdated.slice(0, 3).join(', ')
  fix(
    `${outdated.length} packages are missing or out of date (${some}${outdated.length > 3 ? ', ...' : ''})`,
    'npm ci'
  )
}

/** Returns whether the server can be used */
async function checkServer(local, server, settings) {
  const isPostgres = server.service === 'postgres'
  const host = settings[isPostgres ? 'DB_HOST' : 'REDIS_HOST']
  const address = `${host}:${settings[server.port]}`
  const container = local.publishedPort(ROOT, server)
  try {
    if (isPostgres) await local.withDatabase(settings, query => query('SELECT 1'))
    else await local.redisRunId(settings)
  } catch (error) {
    const [reason] = error.message.split('\n')
    if (container && container !== settings[server.port]) {
      fix(reason, `the container of this clone is on port ${container}: npm run setup moves it`)
    } else if (container || !local.isLocalHost(host)) {
      fix(reason, `check the ${isPostgres ? 'DB_' : 'REDIS_'} settings in .env`)
    } else {
      fix(
        reason,
        `npm run setup starts it${local.dockerProblem(ROOT) ? ' (start Docker first)' : ''}`
      )
    }
    return false
  }
  if (!container) {
    ok(`${server.name} answers on ${address} (not a container of this clone)`)
  } else if (
    container === settings[server.port] &&
    (await local.isOurs(ROOT, server, settings).catch(() => false))
  ) {
    ok(`${server.name} answers on ${address}`)
  } else {
    warn(
      `Another ${server.name} answers on ${address}, not the container of this clone (port ${container}).\n` +
        `Is that intended? If not, stop it, or set ${server.port} in .env to a free port and run npm run setup.`
    )
  }
  return true
}

/** Asks the application's own code, so that the answers cannot differ from what it does */
function readFacts() {
  const args = ['-r', 'ts-node/register', '-r', 'tsconfig-paths/register']
  const { stdout, stderr } = spawnSync('node', [...args, 'src/database/scripts/doctor-facts.ts'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ENV_FILE: '.env' }
  })
  const line = /^FACTS (.*)$/m.exec(stdout)
  if (line) return JSON.parse(line[1])
  fix(
    `The settings cannot be read:\n${stderr.trim().split('\n').slice(0, 8).join('\n')}`,
    'check .env'
  )
}

/** class-validator says it with the class name and a "- property" for each problem */
const readable = problem =>
  [...problem.matchAll(/property (\w+) has failed the following constraints: (.*?) *$/gm)]
    .map(([, name, rules]) => `${name} is not valid (${rules})`)
    .join('\n') || problem

async function checkData(local, settings, pending) {
  if (pending?.length) {
    return fix(
      `${pending.length === 1 ? '1 migration is' : `${pending.length} migrations are`} not applied (the last is ${pending.at(-1)})`,
      'npm run migration:run'
    )
  }
  if (!pending) return fix('The migrations cannot be read', 'check the DB_ settings in .env')
  ok('Tables are up to date')

  const [{ roles, users }] = await local.withDatabase(settings, query =>
    query(`SELECT (SELECT count(*)::int FROM roles) AS roles,
                  (SELECT count(*)::int FROM users) AS users`)
  )
  const missing = [...(roles ? [] : ['roles']), ...(users ? [] : ['users'])]
  if (missing.length) fix(`There are no ${missing.join(' and no ')} yet`, 'npm run setup')
  else ok('There are roles and users')
}

async function checkApiPort(local, port) {
  if (!(await local.isTaken(port))) return ok(`Port ${port} is free for the API`)
  const answer = await fetch(`http://localhost:${port}/api/health/live`, {
    signal: AbortSignal.timeout(3000)
  })
    .then(response => response.text())
    .catch(() => '')
  if (answer.includes('"alive"')) return ok(`Kuybi is running on port ${port}`)
  fix(
    `Another program uses port ${port}, meant for the API`,
    `stop it, or set APP_PORT in .env to a free port, such as ${await local.nextFreePort(port)}`
  )
}

async function doctor() {
  checkInstallation()
  if (mustFix) return

  // Needs the packages that were just checked
  const local = require('./lib/local-environment')
  const envText = local.readEnvFile(ROOT)
  if (envText === undefined) return fix('There is no .env', 'npm run setup')

  const settings = local.settingsFrom(envText)
  const facts = readFacts()
  if (facts) {
    if (!facts.problems.length) ok('Kuybi accepts the settings in .env')
    for (const problem of facts.problems) fix(readable(problem), 'correct it in .env')
  }

  const [postgres, redis] = local.SERVERS
  const hasDatabase = await checkServer(local, postgres, settings)
  await checkServer(local, redis, settings)
  if (hasDatabase && facts) await checkData(local, settings, facts.pendingMigrations)
  await checkApiPort(local, settings.APP_PORT)

  if (facts && !facts.s3) note('File uploads fail until the S3_ settings in .env are yours')
  if (facts && !facts.smtp) note('No email is sent until the SMTP_ settings in .env are yours')
}

doctor()
  .then(() => {
    const things = mustFix === 1 ? '1 thing' : `${mustFix} things`
    console.log(mustFix ? `\n${things} to fix.` : '\nNothing to fix.')
    process.exitCode = mustFix ? 1 : 0
  })
  .catch(error => {
    console.error(error)
    process.exitCode = 1
  })
