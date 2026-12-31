#!/usr/bin/env node
/**
 * The README's quick start on a fresh clone: `npm run setup`, then `npm run dev`
 * up to the first published story and a job done by the worker. Then checks that both
 * processes reload after a change, and that nothing is left behind at the end.
 *
 * Usage: npm run check:dev     (needs Docker, jq, and `npm ci` done here)
 *
 * Like check:fresh-install it tests the last commit, in a temporary clone with its own
 * containers, and removes both at the end.
 */
const { spawn, spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createWorkspace } = require('./lib/fresh-clone')

const { clone, env, freePort, makeClone, quickStart, removeClone } = createWorkspace('kuybi-dev-')
const ok = message => console.log(`ok  ${message}`)

let output = ''
let dev

/** Waits for text that appears after `from`, and returns where the output ended by then */
async function until(pattern, from = 0) {
  const deadline = Date.now() + 60_000
  while (!pattern.test(output.slice(from))) {
    assert.equal(dev.exitCode, null, 'npm run dev has ended')
    assert(Date.now() < deadline, `after 60 seconds still no ${pattern}`)
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  return output.length
}

const API_READY = /^api {4}\|.*successfully started/m
const WORKER_READY = /^worker \|.*Queue worker started/m

const processes = () =>
  spawnSync('ps', ['-Ao', 'pid=,ppid=,pgid='], { encoding: 'utf8' })
    .stdout.trim()
    .split('\n')
    .map(line => line.trim().split(/\s+/).map(Number))
    .map(([pid, parent, group]) => ({ pid, parent, group }))

async function startDev(port) {
  const from = output.length
  dev = spawn('node', [path.join(clone, 'scripts/dev.js')], {
    cwd: clone,
    env: { ...env, APP_PORT: String(port) }
  })
  dev.stdout.on('data', chunk => (output += chunk))
  dev.stderr.on('data', chunk => (output += chunk))
  await Promise.all([until(API_READY, from), until(WORKER_READY, from)])
}

/** Runs `action`, waits for the end, and expects no process to be left; returns the exit code */
async function endOf(action) {
  // The API and the worker each run in a group of their own, with what they started
  const groups = processes().flatMap(({ pid, parent }) => (parent === dev.pid ? [pid] : []))
  assert.equal(groups.length, 2)
  const ended = new Promise(resolve => dev.once('close', resolve))
  action(groups)
  const late = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('npm run dev does not end')), 40_000).unref()
  )
  const code = await Promise.race([ended, late])
  assert.deepEqual(
    processes().filter(({ group }) => groups.includes(group)),
    []
  )
  return code
}

async function check() {
  makeClone()
  const { short, firstStory } = quickStart()
  assert.deepEqual(short.slice(1), ['npm ci', 'npm run setup', 'npm run dev'], 'the README')
  const { status, stdout, stderr } = spawnSync('npm', ['run', 'setup'], {
    cwd: clone,
    env,
    encoding: 'utf8'
  })
  assert.equal(status, 0, stdout + stderr)
  ok('npm run setup')

  const port = await freePort()
  await startDev(port)
  ok('npm run dev starts the API and the worker')

  const script = firstStory.replaceAll('localhost:4040', `127.0.0.1:${port}`)
  const story = spawnSync('bash', ['-euo', 'pipefail', '-c', script], { env, encoding: 'utf8' })
  assert(story.stdout.trimEnd().endsWith('"Hello, Kuybi"'), story.stdout + story.stderr)
  ok('the first story is published')

  // There is no mail server, so the worker says that it got the email and cannot send it
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@kuybi.dev' })
  })
  assert(response.ok, await response.text())
  await until(/^worker \|.*Email is not set up: set SMTP_HOST/m)
  ok('the worker takes a job that the API created')

  const before = output.length
  // Both processes load this file
  fs.appendFileSync(path.join(clone, 'src/config/configuration.ts'), '\n// changed\n')
  await Promise.all([until(API_READY, before), until(WORKER_READY, before)])
  ok('both start again after a change')

  assert.equal(await endOf(() => dev.kill('SIGINT')), 0, 'exit code after Ctrl+C')
  ok('Ctrl+C stops both, and nothing keeps running')

  await startDev(port)
  assert.equal(await endOf(([api]) => process.kill(api, 'SIGKILL')), 1, 'exit code')
  ok('when one of the two dies, the other stops too, and nothing keeps running')
}

check()
  .catch(error => {
    console.error(error, `\nLast output of npm run dev:\n${output.slice(-5000)}`)
    process.exitCode = 1
  })
  .finally(async () => {
    if (dev?.exitCode === null) {
      const ended = new Promise(resolve => dev.once('close', resolve))
      dev.kill('SIGINT')
      dev.kill('SIGINT')
      await ended
    }
    removeClone()
  })
