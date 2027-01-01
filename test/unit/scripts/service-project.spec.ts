/**
 * create:service and update:service, on this repository and on a small stand-in for it.
 * CI also installs, builds and tests a created project.
 */
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const ROOT = resolve(__dirname, '../../..')
const CREATE = join(ROOT, 'scripts/create-service.js')
const FORMAT = 'src/shared/format.ts'
const CACHE = 'src/core/cache.ts'

const dir = mkdtempSync(join(tmpdir(), 'service-project-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.hooksPath=', ...args],
    { cwd, encoding: 'utf8' }
  ).trim()

const commit = (cwd: string) => {
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-q', '--allow-empty', '-m', 'work')
  return git(cwd, 'rev-parse', 'HEAD')
}

const put = (root: string, file: string, content: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), content)
}
const text = (root: string, file: string) => readFileSync(join(root, file), 'utf8')

/** Runs a command as a person would; the output is what they read */
const run = (script: string, ...args: string[]) => {
  try {
    const env = { ...process.env, INIT_CWD: dir }
    const output = execFileSync('node', [script, ...args], { encoding: 'utf8', env, stdio: 'pipe' })
    return { ok: true, output }
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string }
    return { ok: false, output: stdout + stderr }
  }
}

describe('create:service', () => {
  it.each([
    'Orders',
    'orders_1',
    '1orders',
    'orders-',
    'a--b',
    '../orders',
    'orders;x',
    'a'.repeat(41),
    'kuybi',
    'postgres'
  ])('refuses the name %s', name => {
    const { ok, output } = run(CREATE, name, '--out', 'refused')
    expect(ok).toBe(false)
    expect(output).toContain(name)
    expect(output).not.toContain('    at ')
    expect(existsSync(join(dir, 'refused'))).toBe(false)
  })

  it('refuses a missing name, an unknown option and a bad port', () => {
    expect(run(CREATE).output).toContain('Usage')
    expect(run(CREATE, 'orders', '--prot', '1').ok).toBe(false)
    expect(run(CREATE, 'orders', '--port', '70000').output).toContain('--port')
  })

  it('leaves a folder that holds anything as it was', () => {
    put(dir, 'taken/.hidden', 'mine')
    const { ok, output } = run(CREATE, 'orders', '--out', 'taken')
    expect(ok).toBe(false)
    expect(output).toContain('.hidden')
    expect(text(dir, 'taken/.hidden')).toBe('mine')
    expect(existsSync(join(dir, 'taken/package.json'))).toBe(false)
  })

  it('refuses to write into Kuybi itself', () => {
    expect(run(CREATE, 'orders', '--out', join(ROOT, 'orders')).output).toContain('inside Kuybi')
    expect(existsSync(join(ROOT, 'orders'))).toBe(false)
  })

  it('writes a project with its own names and nothing of the features of Kuybi', () => {
    // An empty repository that someone just cloned is a good place
    git(dir, 'init', '-q', 'cloned')
    const { ok, output } = run(CREATE, 'call-center', '--out', 'cloned', '--port', '4075')
    expect(output).toContain('Created call-center')
    expect(ok).toBe(true)

    const project = join(dir, 'cloned')
    const { name, dependencies } = JSON.parse(text(project, 'package.json'))
    expect(name).toBe('call-center')
    expect(dependencies).not.toHaveProperty('sharp')
    expect(dependencies).not.toHaveProperty('@aws-sdk/client-s3')
    expect(existsSync(join(project, 'src/modules/stories'))).toBe(false)
    expect(existsSync(join(project, 'src/service'))).toBe(false)
    expect(text(project, '.env.example')).toMatch(/APP_PORT=4075[\s\S]*DB_NAME=call_center\n/)

    const own = git(project, 'ls-files', '--others', '--exclude-standard').split('\n')
    // The settings KUYBI_SERVICE_NAME and _SECRET keep their names; the value is the project's
    expect(text(project, '.env.example')).toMatch(/^KUYBI_SERVICE_NAME=(?!kuybi)/m)
    const left = own.filter(file => /kuybi[-_ ]service(?!_NAME|_SECRET)/i.test(text(project, file)))
    // Comments of files that are copied as they are
    expect(left.filter(file => !/^(eslint.config.mjs|src\/core\/)/.test(file))).toEqual([])
    expect(own.filter(file => /^\.env$|^keys\//.test(file))).toEqual([])
  }, 120_000)
})

describe('update:service', () => {
  const kuybi = join(dir, 'kuybi')
  const service = join(dir, 'service')
  const update = (...options: string[]) =>
    run(join(kuybi, 'scripts/update-service.js'), 'service', ...options)
  const change = (file: string, line: string, root = kuybi) =>
    appendFileSync(join(root, file), `${line}\n`)

  beforeEach(() => {
    rmSync(kuybi, { recursive: true, force: true })
    rmSync(service, { recursive: true, force: true })

    cpSync(join(ROOT, 'scripts'), join(kuybi, 'scripts'), { recursive: true })
    put(kuybi, 'package.json', text(ROOT, 'package.json'))
    put(kuybi, FORMAT, 'export const format = 1\n')
    put(kuybi, CACHE, "import 'ioredis'\n")
    put(kuybi, 'src/core/old.ts', 'export {}\n')
    put(kuybi, 'src/modules/stories.ts', 'export {}\n')
    git(dir, 'init', '-q', 'kuybi')
    commit(kuybi)
    // Its packages are found from here
    put(kuybi, '.git/info/exclude', 'node_modules\n')
    execFileSync('ln', ['-s', join(ROOT, 'node_modules'), join(kuybi, 'node_modules')])

    const { baseFiles, manifestFor, writeManifest } = jest.requireActual(
      join(ROOT, 'scripts/lib/service-project.js')
    )
    for (const file of baseFiles(kuybi)) put(service, file, text(kuybi, file))
    const manifest = manifestFor(kuybi)
    put(service, 'package.json', JSON.stringify({ dependencies: manifest.packages }))
    writeManifest(service, manifest)
    git(dir, 'init', '-q', 'service')
    commit(service)
  })

  it('takes changed, new and removed files, and nothing else', () => {
    change(FORMAT, '// fixed')
    put(kuybi, 'src/core/added.ts', 'export {}\n')
    rmSync(join(kuybi, 'src/core/old.ts'))
    change('src/modules/stories.ts', '// not for a service')
    const head = commit(kuybi)

    expect(update().ok).toBe(true)
    expect(
      git(service, 'status', '--porcelain', '-uall')
        .split('\n')
        .map(line => line.trim())
    ).toEqual(['M kuybi.json', 'D src/core/old.ts', `M ${FORMAT}`, '?? src/core/added.ts'])
    expect(JSON.parse(text(service, 'kuybi.json')).commit).toBe(head)
    commit(service)
    expect(update().output).toContain('Nothing to update')
    expect(git(service, 'status', '--porcelain')).toBe('')
  })

  it('leaves the project untouched when only features of Kuybi changed', () => {
    change('src/modules/stories.ts', '// not for a service')
    commit(kuybi)
    expect(update().output).toContain('Nothing to update')
    expect(git(service, 'status', '--porcelain')).toBe('')
  })

  describe('a file changed in both', () => {
    const CONFLICT = /CHANGED IN BOTH.*\n {2}src\/shared\/format\.ts/
    const resolve = (...names: string[]) => update(...names.flatMap(name => ['--resolved', name]))
    let first: string

    beforeEach(() => {
      first = git(kuybi, 'rev-parse', 'HEAD')
      change(FORMAT, '// ours', service)
      commit(service)
      change(FORMAT, '// theirs')
      commit(kuybi)
    })

    it('is never overwritten, and is reported until it is resolved', () => {
      expect(update().output).toMatch(CONFLICT)
      expect(text(service, FORMAT)).toBe('export const format = 1\n// ours\n')
      put(service, 'src/mine.ts', '// unrelated\n')
      commit(service)
      expect(update().output).toMatch(CONFLICT)
      expect(git(service, 'status', '--porcelain')).toBe('')

      // Merged by hand, and said so before committing
      change(FORMAT, '// theirs', service)
      expect(resolve(FORMAT).ok).toBe(true)
      commit(service)
      const { output } = update()
      expect(output).toContain('Nothing to update')
      expect(output).toMatch(/left alone:\n {2}src\/shared\/format\.ts/)
      expect(git(service, 'status', '--porcelain')).toBe('')
    })

    it('shows everything since the version the service has, also after another update', () => {
      update()
      commit(service)
      change(FORMAT, '// theirs again')
      change(CACHE, '// fixed')
      const latest = commit(kuybi)
      const { output } = update()
      expect(output).toMatch(CONFLICT)
      expect(output).toContain(`diff ${first.slice(0, 7)} ${latest.slice(0, 7)} -- ${FORMAT}`)
      expect(text(service, CACHE)).toContain('// fixed')
    })

    it('is reported again when Kuybi changed it after the report that was resolved', () => {
      update()
      commit(service)
      change(FORMAT, '// not reported yet')
      commit(kuybi)
      resolve(FORMAT)
      commit(service)
      expect(update().output).toMatch(CONFLICT)
    })

    it('needs no word when the service takes the version of Kuybi', () => {
      update()
      put(service, FORMAT, text(kuybi, FORMAT))
      commit(service)
      expect(update().output).not.toContain(FORMAT)
      expect(text(service, 'kuybi.json')).not.toContain('unresolved')
    })

    it('is updated when the service drops its own change', () => {
      update()
      put(service, FORMAT, 'export const format = 1\n')
      commit(service)
      expect(update().output).toMatch(/Updated:\n {2}src\/shared\/format\.ts/)
      expect(text(service, FORMAT)).toContain('// theirs')
    })

    it('can be a file that Kuybi removed', () => {
      rmSync(join(kuybi, FORMAT))
      commit(kuybi)
      expect(update().output).toMatch(CONFLICT)
      commit(service)
      expect(update().output).toMatch(CONFLICT)
      resolve(FORMAT)
      commit(service)
      expect(update().output).not.toContain(FORMAT)
      expect(existsSync(join(service, FORMAT))).toBe(true)
    })

    it('is only resolved by its exact name', () => {
      update()
      commit(service)
      expect(resolve(FORMAT, 'src/shared/typo.ts')).toEqual({
        ok: false,
        output: expect.stringContaining('src/shared/typo.ts')
      })
      expect(git(service, 'status', '--porcelain')).toBe('')
      expect(update().output).toMatch(CONFLICT)
    })
  })

  it('reports a package until it is changed or resolved', () => {
    const packages = JSON.parse(text(kuybi, 'package.json'))
    packages.dependencies.ioredis = '^99.0.0'
    put(kuybi, 'package.json', JSON.stringify(packages))
    change(CACHE, '// uses it')
    commit(kuybi)
    update()
    commit(service)
    expect(update().output).toContain('"ioredis@^99.0.0"')

    const own = JSON.parse(text(service, 'package.json'))
    own.dependencies.ioredis = '^99.0.0'
    put(service, 'package.json', JSON.stringify(own))
    commit(service)
    expect(update().output).toContain('Nothing to update')
    expect(git(service, 'status', '--porcelain')).toBe('')

    own.dependencies.ioredis = '^98.0.0'
    put(service, 'package.json', JSON.stringify(own))
    commit(service)
    expect(update().output).toContain('"ioredis@^99.0.0"')
    expect(update('--resolved', 'ioredis').ok).toBe(true)
    commit(service)
    expect(update().output).toContain('Nothing to update')
  })

  it('previews an update without changing anything', () => {
    change(FORMAT, '// fixed')
    rmSync(join(kuybi, 'src/core/old.ts'))
    commit(kuybi)
    put(service, 'src/mine.ts', '// not committed\n')

    const { ok, output } = update('--preview')
    expect(ok).toBe(true)
    expect(output).toContain('nothing was changed')
    expect(output).toContain(FORMAT)
    expect(output).toContain('src/core/old.ts')
    expect(git(service, 'status', '--porcelain')).toBe('?? src/mine.ts')
  })

  it('keeps a file the service deleted deleted, and one it added itself', () => {
    rmSync(join(service, CACHE))
    put(service, 'src/core/added.ts', '// ours\n')
    commit(service)
    change(CACHE, '// theirs')
    put(kuybi, 'src/core/added.ts', '// theirs\n')
    commit(kuybi)

    expect(update().output).toMatch(
      /CHANGED IN BOTH.*\n {2}src\/core\/added\.ts\n {2}src\/core\/cache\.ts/
    )
    expect(existsSync(join(service, CACHE))).toBe(false)
    expect(text(service, 'src/core/added.ts')).toBe('// ours\n')
  })

  it('does not take other line endings for an edit', () => {
    put(service, FORMAT, text(service, FORMAT).replace(/\n/g, '\r\n'))
    commit(service)
    change(FORMAT, '// fixed')
    commit(kuybi)
    expect(update().output).not.toContain('CHANGED IN BOTH')
    expect(text(service, FORMAT)).toContain('// fixed')
  })

  it('reports packages and tables that need a hand', () => {
    const packages = JSON.parse(text(kuybi, 'package.json'))
    packages.dependencies.ioredis = '^99.0.0'
    put(kuybi, 'package.json', JSON.stringify(packages))
    change(CACHE, "import 'helmet'")
    put(kuybi, 'src/core/outbox/message.entity.ts', 'export {}\n')
    commit(kuybi)

    const { output } = update()
    expect(output).toContain(`"helmet@${packages.dependencies.helmet}" "ioredis@^99.0.0"`)
    expect(output).toContain('migration:generate')
    // The person changes it, with the command that was printed
    expect(git(service, 'diff', '--name-only')).not.toContain('package.json')
  })

  it('changes nothing when it cannot be undone or would go back', () => {
    change(FORMAT, '// fixed')
    const newer = commit(kuybi)
    put(service, 'src/mine.ts', '// not committed\n')
    expect(update()).toEqual({ ok: false, output: expect.stringContaining('uncommitted') })
    rmSync(join(service, 'src/mine.ts'))

    expect(update().ok).toBe(true)
    commit(service)
    git(kuybi, 'reset', '-q', '--hard', `${newer}~1`)
    expect(update()).toEqual({ ok: false, output: expect.stringContaining('git pull') })
    expect(text(service, FORMAT)).toContain('// fixed')
    expect(update('--force').ok).toBe(true)
    expect(text(service, FORMAT)).not.toContain('// fixed')
  })

  it('refuses a record that points outside the base', () => {
    const manifest = JSON.parse(text(service, 'kuybi.json'))
    for (const file of ['src/core/../../package.json', '/etc/hosts', 'package.json']) {
      put(service, 'kuybi.json', JSON.stringify({ ...manifest, files: { [file]: 'x' } }))
      commit(service)
      expect(update()).toEqual({ ok: false, output: expect.stringContaining('outside the base') })
    }
    expect(existsSync(join(service, 'package.json'))).toBe(true)
  })

  it('says so when the folder is not a created service', () => {
    rmSync(join(service, 'kuybi.json'))
    expect(update()).toEqual({ ok: false, output: expect.stringContaining('create:service') })
  })
})
