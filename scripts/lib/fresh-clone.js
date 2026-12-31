/** A temporary clone with containers of its own, for the checks that act as a new user */
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')

/** One command per line, without comments */
const commandsIn = block =>
  block
    .split('\n')
    .map(line => line.replace(/\s+#.*/, '').trim())
    .filter(Boolean)

function createWorkspace(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  const clone = path.join(dir, 'kuybi')

  /** Only these: the result must not depend on the shell or .env of whoever runs this */
  const env = {
    COMPOSE_PROJECT_NAME: path.basename(dir).toLowerCase(),
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => /^(PATH|HOME|DOCKER_\w+)$/.test(key))
    )
  }

  /** The last commit, with the packages that are installed here */
  function makeClone() {
    const { status, stderr } = spawnSync('git', ['clone', '--quiet', ROOT, clone], {
      encoding: 'utf8'
    })
    assert.equal(status, 0, stderr)
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(clone, 'node_modules'))
  }

  /** The README's quick start: the short way, the same step by step, and the first story */
  function quickStart() {
    const readme = fs.readFileSync(path.join(clone, 'README.md'), 'utf8')
    const section = readme.split(/^## /m).find(text => text.startsWith('Quick start'))
    const [short, steps, firstStory] = [...section.matchAll(/^```bash\n([\s\S]*?)^```/gm)].map(
      match => match[1]
    )
    return { short: commandsIn(short), steps: commandsIn(steps), firstStory }
  }

  function removeClone() {
    // Only this project's containers and volumes: COMPOSE_PROJECT_NAME is unique
    if (fs.existsSync(path.join(clone, 'docker-compose.yml'))) {
      spawnSync('docker', ['compose', 'down', '--volumes'], { cwd: clone, env, stdio: 'ignore' })
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }

  return { clone, dir, env, freePort, isTaken, makeClone, quickStart, removeClone }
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

module.exports = { createWorkspace }
