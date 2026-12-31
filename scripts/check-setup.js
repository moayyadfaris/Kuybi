#!/usr/bin/env node
/**
 * Runs `npm run setup` on a fresh clone in the situations that usually go wrong: ports in
 * use, an interruption, a second run over edited data, and another server on our port.
 *
 * Usage: npm run check:setup     (needs Docker, and `npm ci` done here)
 *
 * Like check:fresh-install it tests the last commit, in a temporary clone with its own
 * containers, and removes both at the end.
 */
const { spawn } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { parse } = require('dotenv')
const { createWorkspace } = require('./lib/fresh-clone')
const { settingsFrom, withDatabase } = require('./lib/local-environment')

const { clone, env, isTaken, makeClone, removeClone } = createWorkspace('kuybi-setup-')
const file = path.join(clone, '.env')
const ok = message => console.log(`ok  ${message}`)
const servers = []

/** Runs setup as a person would; `until` interrupts it with Ctrl+C at that text */
function setup({ args = [], variables = {}, until } = {}) {
  return new Promise(resolve => {
    const child = spawn('npm', ['run', '--silent', 'setup', '--', ...args], {
      cwd: clone,
      env: { ...env, ...variables },
      detached: true
    })
    let output = ''
    const read = chunk => {
      output += chunk
      if (until && output.includes(until)) {
        until = undefined
        // The whole group, like a terminal
        process.kill(-child.pid, 'SIGINT')
      }
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.once('close', status => resolve({ status, output }))
  })
}

const listen = (port, onConnection) =>
  new Promise((resolve, reject) => {
    const server = net.createServer(onConnection)
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      servers.push(server)
      resolve()
    })
  })

/** Answers like a Redis server that is not ours */
const otherRedis = socket => {
  socket.on('error', () => undefined)
  socket.on('data', data => {
    for (const command of data.toString().split(/(?=^\*\d+\r\n)/m)) {
      const info = 'run_id:0000000000000000000000000000000000000000\r\n'
      const isInfo = /\r\ninfo\r\n/i.test(command)
      socket.write(isInfo ? `$${info.length}\r\n${info}\r\n` : '+OK\r\n')
    }
  })
}

const query = sql =>
  withDatabase(settingsFrom(fs.readFileSync(file), {}), ask => ask(sql)).then(rows => rows[0])

async function check() {
  makeClone()
  const example = parse(fs.readFileSync(path.join(clone, '.env.example')))
  for (const name of ['DB_PORT', 'REDIS_PORT']) {
    if (!(await isTaken(Number(example[name])))) {
      await listen(Number(example[name]), socket => socket.destroy())
    }
  }

  let run = await setup({ variables: { DB_HOST: 'db.example.com' } })
  assert.equal(run.status, 1, run.output)
  assert.match(run.output, /DB_HOST is "db\.example\.com"/)
  assert(!fs.existsSync(file))
  ok('a database on another computer is refused, and nothing is created')

  run = await setup({ until: 'Roles and permissions ...' })
  assert.notEqual(run.status, 0, run.output)
  const created = fs.readFileSync(file, 'utf8')
  const settings = parse(created)
  assert.notEqual(settings.JWT_SECRET, example.JWT_SECRET)
  assert.notEqual(settings.DB_PORT, example.DB_PORT)
  assert.notEqual(settings.REDIS_PORT, example.REDIS_PORT)
  assert.equal((await query('SELECT count(*)::int AS n FROM users')).n, 0)
  ok('with both ports in use, a new .env gets free ones and a secret of its own')

  run = await setup()
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /admin@kuybi\.dev with Admin@123/)
  assert.equal(fs.readFileSync(file, 'utf8'), created)
  assert.equal((await query('SELECT count(*)::int AS n FROM users')).n, 1)
  assert((await query('SELECT count(*)::int AS n FROM countries')).n > 0)
  ok('after an interruption between the tables and the roles, it continues')

  // What a person may have done meanwhile
  const edited = `${created}\n# mine\nTHROTTLE_LIMIT=5000\n`
  fs.writeFileSync(file, edited)
  await query(`UPDATE users SET email = 'me@example.com'`)
  await query(`UPDATE countries SET name = 'Edited' WHERE iso = 'US'`)
  await query(`UPDATE roles SET description = 'Edited' WHERE id = 1`)
  await query(`DELETE FROM countries WHERE iso = 'CA'`)
  run = await setup()
  assert.equal(run.status, 0, run.output)
  assert.equal(fs.readFileSync(file, 'utf8'), edited)
  assert.deepEqual(await query(`SELECT count(*)::int AS n, min(email) AS email FROM users`), {
    n: 1,
    email: 'me@example.com'
  })
  assert.equal((await query(`SELECT name FROM countries WHERE iso = 'US'`)).name, 'Edited')
  assert.equal((await query('SELECT description AS d FROM roles WHERE id = 1')).d, 'Edited')
  assert.equal((await query(`SELECT count(*)::int AS n FROM countries WHERE iso = 'CA'`)).n, 1)
  ok('a second run keeps .env, users, countries and roles, and adds what is missing')

  const taken = edited.replace(/^DB_PORT=.*$/m, `DB_PORT=${example.DB_PORT}`)
  fs.writeFileSync(file, taken)
  run = await setup()
  assert.equal(run.status, 1, run.output)
  assert.match(run.output, /set DB_PORT in \.env to a free port/)
  assert.equal(fs.readFileSync(file, 'utf8'), taken)
  ok('a port in use stops it when .env exists already, and .env stays as it is')

  // macOS lets another program take one address of a port that Docker publishes; Linux does not
  fs.writeFileSync(file, `${edited}REDIS_HOST=127.0.0.1\n`)
  const shared = await listen(Number(settings.REDIS_PORT), otherRedis).then(
    () => true,
    error => {
      if (error.code === 'EADDRINUSE') return false
      throw error
    }
  )
  if (shared) {
    run = await setup()
    assert.equal(run.status, 1, run.output)
    assert.match(run.output, /Another Redis answers on port/)
    assert(!run.output.includes('Tables ...'), run.output)
    ok('another server on the port of our container is noticed before anything is written')
  }
}

check()
  .catch(error => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    for (const server of servers) server.close()
    removeClone()
  })
