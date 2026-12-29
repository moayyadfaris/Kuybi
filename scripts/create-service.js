#!/usr/bin/env node
/**
 * Writes a separate project for a new service, built on Kuybi's base (docs/adr/0014):
 *
 *   npm run create:service -- orders [--out ../orders] [--port 4060]
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { parseArgs } = require('node:util')
const prettier = require('prettier')
const {
  baseFiles,
  git,
  manifestFor,
  packagesFor,
  repositoryFiles,
  UserError,
  writeManifest
} = require('./lib/service-project')

/** Kuybi's own names, and databases that PostgreSQL creates itself */
const RESERVED = ['kuybi', 'kuybi-service', 'postgres', 'template0', 'template1']

/** Kept from Kuybi's devDependencies */
const DEV_PACKAGES = [
  '@eslint/js',
  '@nestjs/cli',
  '@nestjs/schematics',
  '@nestjs/testing',
  '@types/express',
  '@types/jest',
  '@types/node',
  '@types/supertest',
  'eslint',
  'eslint-config-prettier',
  'eslint-import-resolver-typescript',
  'eslint-plugin-import-x',
  'eslint-plugin-prettier',
  'eslint-plugin-simple-import-sort',
  'eslint-plugin-unused-imports',
  'globals',
  'jest',
  'prettier',
  'supertest',
  'ts-jest',
  'ts-node',
  'tsconfig-paths',
  'typescript',
  'typescript-eslint'
]

const TS_NODE = 'ts-node -r tsconfig-paths/register'
const JEST = 'NODE_OPTIONS=--experimental-vm-modules jest'
const SCRIPTS = {
  build: 'nest build',
  'start:dev': 'nest start --watch',
  'start:prod': 'node dist/main.js',
  'start:worker': 'node dist/worker.js',
  'start:worker:dev': `${TS_NODE} src/worker.ts`,
  lint: 'eslint "{src,test}/**/*.ts" --fix',
  'lint:check': 'eslint "{src,test}/**/*.ts" --max-warnings=0',
  typecheck: 'tsc --noEmit --incremental false -p tsconfig.eslint.json',
  test: JEST,
  'migration:run': `${TS_NODE} src/database/scripts/run-migrations.ts`,
  'migration:run:prod': 'node dist/database/scripts/run-migrations.js',
  'migration:revert': `${TS_NODE} src/database/scripts/revert-migrations.ts`,
  'migration:revert:prod': 'node dist/database/scripts/revert-migrations.js',
  'migration:generate': `${TS_NODE} ./node_modules/typeorm/cli.js migration:generate -d src/database/data-source.ts`
}

function readArguments(argv, cwd) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { out: { type: 'string' }, port: { type: 'string', default: '4060' } }
    })
  } catch (error) {
    throw new UserError(error.message)
  }
  const { values, positionals } = parsed
  const [name] = positionals
  if (positionals.length !== 1) {
    throw new UserError('Usage: npm run create:service -- <name> [--out <folder>] [--port <port>]')
  }
  // It becomes a package name, a database name and a Redis prefix
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || name.length > 40) {
    throw new UserError(
      `"${name}" cannot be used: take up to 40 lowercase letters, digits and single dashes, starting with a letter`
    )
  }
  if (RESERVED.includes(name)) throw new UserError(`"${name}" is already in use: take another name`)
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new UserError(`--port must be a port number, not "${values.port}"`)
  }
  return { name, port, out: values.out && path.resolve(cwd, values.out) }
}

function checkFolder(root, out) {
  const inside = path.relative(root, out)
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
    throw new UserError(`${out} is inside Kuybi: a service is a project of its own`)
  }
  if (!fs.existsSync(out)) return
  if (!fs.statSync(out).isDirectory()) throw new UserError(`${out} is a file`)
  // An empty repository that was just cloned is fine
  const found = fs.readdirSync(out).filter(name => name !== '.git')
  if (found.length) throw new UserError(`${out} is not empty (it has ${found[0]})`)
}

/** Replaces text that must be there: a change in Kuybi's file must not pass unnoticed */
function edit(file, content, replacements) {
  return replacements.reduce((text, [from, to]) => {
    if (!text.includes(from)) throw new Error(`${file} no longer contains: ${from}`)
    return text.replaceAll(from, to)
  }, content)
}

/** The files of the new project, except the base and the lock file: path -> content */
function projectFiles(root, { name, port }) {
  const database = name.replaceAll('-', '_')
  const title = name.replace(
    /(^|-)([a-z0-9])/g,
    (_, dash, letter) => (dash ? ' ' : '') + letter.toUpperCase()
  )
  const read = file => fs.readFileSync(path.join(root, file), 'utf8')
  const rename = text =>
    text
      .replaceAll('kuybi-service', name)
      .replaceAll('kuybi_service', database)
      .replaceAll('kuybi_test', `${database}_test`)
      .replaceAll('Kuybi Service', title)
      .replaceAll('4060', String(port))
  const files = {}

  for (const file of repositoryFiles(root, ['src/service', 'test/service'])) {
    if (file !== 'src/service/README.md') {
      files[file.replace(/^(src|test)\/service\//, '$1/')] = rename(read(file))
    }
  }
  for (const file of repositoryFiles(root, ['templates/service'])) {
    files[file.slice('templates/service/'.length)] = rename(read(file))
  }
  for (const file of [
    '.nvmrc',
    '.prettierrc',
    '.gitignore',
    '.dockerignore',
    'eslint.config.mjs',
    'nest-cli.json',
    'tsconfig.build.json',
    'tsconfig.eslint.json',
    'test/jest-setup.ts'
  ]) {
    files[file] = read(file)
  }
  files['tsconfig.json'] = edit('tsconfig.json', read('tsconfig.json'), [
    ['./src/service/*', './src/*'],
    ['      "@app/*": ["./src/*"],\n', ''],
    ['      "@modules/*": ["./src/modules/*"],\n', '']
  ])
  files['docker-compose.yml'] = edit('docker-compose.yml', read('docker-compose.yml'), [
    ['DB_NAME:-kuybi', `DB_NAME:-${database}`]
  ])
  files.Dockerfile = edit('Dockerfile', read('Dockerfile'), [
    ['bcrypt, sharp fallback builds', 'bcrypt'],
    ['4040', String(port)],
    ['COPY --chown=node:node LICENSE NOTICE ./', 'COPY --chown=node:node licenses ./licenses'],
    ['#   dashboard: ["node", "dist/dashboard.js"]\n', '']
  ])
  files['.env.example'] = rename(
    edit('.env.service.example', read('.env.service.example'), [
      [
        read('.env.service.example').split('NODE_ENV=')[0],
        `# Settings of ${title}. Copy to .env, which is never committed.\n` +
          '#\n' +
          '# Only what a service usually changes is listed. Every other setting of the base (logs,\n' +
          '# rate limits, tracing, email, ...) works here too and is described in\n' +
          '# https://github.com/moayyadfaris/Kuybi/blob/main/.env.example\n\n'
      ]
    ])
  )
  // The base is Kuybi's work, under its license
  files['licenses/kuybi/LICENSE'] = read('LICENSE')
  files['licenses/kuybi/NOTICE'] = read('NOTICE')
  return files
}

function packageJson(root, name) {
  const kuybi = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const dependencies = packagesFor(root, [
    ...baseFiles(root),
    ...repositoryFiles(root, ['src/service'])
  ])
  const types = Object.keys(dependencies).map(dependency => `@types/${dependency}`)
  const dev = [...new Set([...DEV_PACKAGES, ...types.filter(type => kuybi.devDependencies[type])])]
  return {
    name,
    version: '0.1.0',
    private: true,
    license: 'UNLICENSED',
    ...(kuybi.engines && { engines: kuybi.engines }),
    scripts: SCRIPTS,
    dependencies,
    devDependencies: Object.fromEntries(
      dev.sort().map(dependency => [dependency, kuybi.devDependencies[dependency]])
    )
  }
}

/** Starts from Kuybi's lock file, so the service gets the versions Kuybi is tested with */
function lock(root, out, manifest) {
  const file = path.join(out, 'package-lock.json')
  fs.copyFileSync(path.join(root, 'package-lock.json'), file)
  const args = ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund']
  const { status, stderr } = spawnSync('npm', args, { cwd: out, encoding: 'utf8' })
  if (status !== 0) {
    fs.rmSync(file)
    console.warn(`Could not write package-lock.json; "npm install" will do it.\n${stderr ?? ''}`)
    return
  }
  // Install scripts that Kuybi allows, for the packages that are left
  const { allowScripts = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const { packages } = JSON.parse(fs.readFileSync(file, 'utf8'))
  const present = new Set(
    Object.keys(packages).map(entry => entry.slice(entry.lastIndexOf('node_modules/') + 13))
  )
  const kept = Object.entries(allowScripts).filter(([entry]) =>
    present.has(entry.replace(/(.)@.*$/, '$1'))
  )
  write(out, 'package.json', json({ ...manifest, allowScripts: Object.fromEntries(kept) }))
}

const json = value => `${JSON.stringify(value, null, 2)}\n`

function write(out, file, content) {
  const target = path.join(out, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
}

async function createService(root, argv, cwd) {
  const { name, port, out = path.resolve(root, '..', name) } = readArguments(argv, cwd)
  checkFolder(root, out)

  // Everything is read and formatted before the first file is written
  const style = JSON.parse(fs.readFileSync(path.join(root, '.prettierrc'), 'utf8'))
  const files = projectFiles(root, { name, port })
  for (const file of Object.keys(files).filter(entry => /\.(ts|md|json|yml)$/.test(entry))) {
    files[file] = await prettier.format(files[file], { ...style, filepath: file })
  }
  const manifest = manifestFor(root)
  const packages = packageJson(root, name)

  for (const file of baseFiles(root)) write(out, file, fs.readFileSync(path.join(root, file)))
  for (const [file, content] of Object.entries(files)) write(out, file, content)
  write(out, 'package.json', json(packages))
  writeManifest(out, manifest)
  lock(root, out, packages)
  if (!fs.existsSync(path.join(out, '.git'))) git(out, 'init', '-q', '-b', 'main')
  return { name, out }
}

module.exports = { createService }

if (require.main === module) {
  const root = path.resolve(__dirname, '..')
  createService(root, process.argv.slice(2), process.env.INIT_CWD ?? process.cwd())
    .then(({ name, out }) => {
      if (git(root, 'status', '--porcelain', '--', 'src')) {
        console.warn('Note: src has changes that are not committed; they were copied too.')
      }
      console.log(`Created ${name} in ${out}

  cd ${out}
  npm ci
  git add -A && git commit -m "Start from Kuybi Service"

Then follow README.md to connect it to your Kuybi.`)
    })
    .catch(error => {
      console.error(error instanceof UserError ? error.message : error)
      process.exitCode = 1
    })
}
