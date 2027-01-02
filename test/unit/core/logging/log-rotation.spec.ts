/**
 * Log rotation with several processes on one folder (PM2 cluster instances and the worker):
 * every line is kept exactly once and every archive is shipped exactly once.
 */
import type { ConfigService } from '@nestjs/config'
import { type ChildProcess, fork } from 'child_process'
import { once } from 'events'
import * as fs from 'fs'
import { createServer, type Server } from 'http'
import type { PinoLogger } from 'nestjs-pino'
import type { AddressInfo } from 'net'
import * as os from 'os'
import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'

import { LogMaintenanceService } from '@core/logging/log-maintenance.service'

let dir: string
let archiveDir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kuybi-logs-'))
  archiveDir = path.join(dir, 'archive')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const archives = () => (fs.existsSync(archiveDir) ? fs.readdirSync(archiveDir).sort() : [])

describe('log rotation with several processes', () => {
  const children: ChildProcess[] = []
  afterEach(() => children.splice(0).forEach(child => child.kill('SIGKILL')))

  const answer = async (child: ChildProcess, message?: string) => {
    const stopWaiting = new AbortController()
    const { signal } = stopWaiting
    const reply = Promise.race([
      once(child, 'message', { signal }),
      once(child, 'exit', { signal }).then(([code]) => {
        throw new Error(`A log writer stopped with exit code ${code}`)
      })
    ])
    if (message) child.send(message)
    try {
      return (await reply)[0] as { written?: number }
    } finally {
      stopWaiting.abort()
    }
  }

  it('keeps every line once', async () => {
    const writer = path.join(__dirname, 'support/log-writer.ts')
    for (let i = 0; i < 3; i++) {
      children.push(
        // The ts-node command, as the npm scripts use it: unlike `node -r ts-node/register`,
        // it is not active in the worker thread where pino loads the transport
        fork(require.resolve('ts-node/dist/bin'), ['-r', 'tsconfig-paths/register', writer], {
          execArgv: [],
          env: {
            ...process.env,
            NODE_OPTIONS: '',
            TS_NODE_TRANSPILE_ONLY: 'true',
            TS_NODE_COMPILER_OPTIONS: JSON.stringify({ rootDir: process.cwd() }),
            LOG_TEST_ID: `p${i}`,
            LOG_TEST_DIR: dir
          }
        })
      )
    }
    await Promise.all(children.map(child => answer(child)))
    await sleep(500)
    for (let round = 0; round < 5; round++) {
      await Promise.all(children.map(child => answer(child, 'rotate')))
      await sleep(300)
    }
    const totals = await Promise.all(children.map(child => answer(child, 'stop')))
    const written = totals.reduce((sum, { written = 0 }) => sum + written, 0)

    const files = archives().map(name => path.join(archiveDir, name))
    const lines = [path.join(dir, 'server.log'), ...files].flatMap(file =>
      fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []
    )
    // JSON.parse throws on a line another process wrote into
    const ids = lines.map(line => (JSON.parse(line) as { line: string }).line)

    expect(files.length).toBeGreaterThanOrEqual(5)
    expect(written).toBeGreaterThan(1000)
    expect(ids).toHaveLength(written)
    expect(new Set(ids).size).toBe(written)
  }, 60_000)
})

describe('log archives', () => {
  let sink: Server
  let shipped: { name: string; body: string }[]
  let status: number

  beforeEach(async () => {
    shipped = []
    status = 200
    sink = createServer((req, res) => {
      let body = ''
      req.on('data', chunk => (body += chunk))
      req.on('end', () => {
        shipped.push({ name: String(req.headers['x-log-filename']), body })
        res.writeHead(status).end()
      })
    }).listen(0, '127.0.0.1')
    await once(sink, 'listening')
  })
  afterEach(() => {
    jest.restoreAllMocks()
    sink.closeAllConnections()
    sink.close()
  })

  const service = (shipping = true) => {
    const logging = {
      directories: { active: dir, archive: archiveDir },
      rotation: { enabled: true, maxBytes: 100, checkIntervalMinutes: 0 },
      retentionDays: 7,
      shipper: {
        enabled: shipping,
        endpoint: `http://127.0.0.1:${(sink.address() as AddressInfo).port}`
      }
    }
    const logger = { info() {}, debug() {}, warn() {}, error() {} } as unknown as PinoLogger
    return new LogMaintenanceService(
      {
        get: (key: string) => (key === 'logging' ? logging : 'production')
      } as unknown as ConfigService,
      logger
    )
  }
  const write = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text)

  it('ships both files, each once, whichever process rotated them', async () => {
    write('server.log', 's'.repeat(200))
    write('error.log', 'e'.repeat(200))
    const processes = [service(), service(), service()]

    await Promise.all(processes.map(one => one.rotate(false)))
    await Promise.all(processes.map(one => one.rotate(false)))

    expect(shipped.map(({ name }) => name).sort()).toEqual(archives())
    expect(shipped.map(({ body }) => body).sort()).toEqual(['e'.repeat(200), 's'.repeat(200)])
  }, 20_000)

  it('ships lines that reach the file just after it was renamed', async () => {
    write('server.log', 's'.repeat(200))
    const open = fs.openSync(path.join(dir, 'server.log'), 'a')
    const rotating = service().rotate(false)
    await sleep(500)
    fs.writeSync(open, 'late')
    fs.closeSync(open)
    await rotating

    expect(shipped.map(({ body }) => body)).toEqual(['s'.repeat(200) + 'late'])
  }, 20_000)

  it('sends an archive again at the next check when the remote side failed', async () => {
    write('server.log', 's'.repeat(200))
    const one = service()
    status = 503
    await one.rotate(false)
    status = 200
    await one.rotate(false)
    await one.rotate(false)

    expect(shipped).toHaveLength(2)
    expect(shipped[1]).toEqual(shipped[0])
  }, 20_000)

  it('makes no archive from an empty file at midnight', async () => {
    write('server.log', 'one line\n')
    write('error.log', '')
    await service(false).nightlyRotationAndCleanup()

    expect(archives()).toEqual([expect.stringMatching(/^server_.*\.log$/)])
  })

  it('leaves a small file alone at a size check', async () => {
    write('server.log', 'one line\n')
    await service(false).rotate(false)

    expect(archives()).toEqual([])
  })

  it('works when the archive folder is on another disk', async () => {
    write('server.log', 's'.repeat(200))
    const rename = fs.promises.rename
    jest.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      if (path.dirname(String(to)) === archiveDir) {
        throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' })
      }
      return rename(from, to)
    })
    await service().rotate(false)

    expect(archives()).toHaveLength(1)
    expect(fs.readdirSync(dir)).toEqual(['archive'])
    expect(shipped.map(({ body }) => body)).toEqual(['s'.repeat(200)])
  }, 20_000)

  it('deletes expired archives from several processes at once', async () => {
    fs.mkdirSync(archiveDir)
    const old = path.join(archiveDir, 'server_old.log')
    fs.writeFileSync(old, 'x')
    fs.utimesSync(old, 1, 1)

    await Promise.all([service(false), service(false)].map(one => one.nightlyRotationAndCleanup()))
    expect(archives()).toEqual([])
  })
})
