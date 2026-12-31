#!/usr/bin/env node
/**
 * Runs the API and the worker in one terminal: npm run dev
 *
 * Both start again when their code changes, and Ctrl+C stops both. Each line of output
 * begins with the name of the process that wrote it.
 */
const { spawn } = require('node:child_process')
const path = require('node:path')
const readline = require('node:readline')

const ROOT = path.resolve(__dirname, '..')
const useColor = !!process.stdout.isTTY && !process.env.NO_COLOR

const PROCESSES = [
  {
    name: 'api',
    color: 36,
    args: [
      'node_modules/@nestjs/cli/bin/nest.js',
      'start',
      '--watch',
      '--preserveWatchOutput',
      // On Linux the shell would keep Ctrl+C to itself, and the API would run on
      '--no-shell'
    ]
  },
  {
    name: 'worker',
    color: 35,
    args: [
      '--watch',
      '--watch-preserve-output',
      ...['-r', 'ts-node/register', '-r', 'tsconfig-paths/register'],
      'src/worker.ts'
    ]
  }
]
const width = Math.max(...PROCESSES.map(({ name }) => name.length))

let stopping = false
const running = new Set()

function start({ name, color, args }) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    // They see a pipe instead of the terminal, and would drop their colours
    env: { ...process.env, ...(useColor && { FORCE_COLOR: '1' }) },
    // A group of its own: Ctrl+C reaches this process only, which then stops each one once
    detached: true
  })
  running.add(child)

  const label = `${name.padEnd(width)} |`
  const prefix = useColor ? `\x1b[${color}m${label}\x1b[0m` : label
  for (const stream of ['stdout', 'stderr']) {
    readline
      .createInterface({ input: child[stream], crlfDelay: Infinity })
      .on('line', line => process[stream].write(`${prefix} ${line}\n`))
  }

  child.once('error', error => console.error(`${prefix} cannot start: ${error.message}`))
  child.once('exit', (code, signal) => {
    if (stopping) return
    console.error(`${prefix} ended (${signal ?? `exit code ${code}`}); stopping`)
    process.exitCode = 1
    // What it started may still run
    signalGroup(child, 'SIGTERM')
    stop('SIGTERM')
  })
  // Comes after the last output, also that of the processes it started
  child.once('close', () => running.delete(child))
}

function signalGroup(child, signal) {
  try {
    process.kill(-child.pid, signal)
  } catch {
    // Everything in it has ended
  }
}

function stop(signal) {
  if (stopping) return
  stopping = true
  for (const child of running) child.kill(signal)
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!stopping) return stop(signal === 'SIGHUP' ? 'SIGTERM' : signal)
    if (signal !== 'SIGINT') return
    // Ctrl+C again: do not wait for open requests and jobs any longer
    for (const child of running) signalGroup(child, 'SIGKILL')
  })
}

PROCESSES.forEach(start)
