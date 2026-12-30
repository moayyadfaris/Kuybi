/**
 * What create-service.js and update-service.js share: which files are the base, what a
 * service records about them (kuybi.json), and how an update decides about each file.
 */
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { builtinModules } = require('node:module')
const path = require('node:path')
const ts = require('typescript')

const BASE_DIRS = ['src/core', 'src/shared', 'src/infrastructure']
const MANIFEST = 'kuybi.json'

/** Needed at run time although no file of the base imports them by name */
const IMPLICIT_PACKAGES = ['@nestjs/platform-express', 'passport', 'pg', 'pino-http', 'pino-pretty']

/** A problem to explain to the person running the command, without a stack trace */
class UserError extends Error {}

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** Files of the repository under these paths: committed or not, but never ignored ones */
function repositoryFiles(root, paths) {
  const listed = git(
    root,
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...paths
  )
  return [...new Set(listed.split('\0'))]
    .filter(file => file && fs.existsSync(path.join(root, file)))
    .sort()
}

const baseFiles = root => repositoryFiles(root, BASE_DIRS)

/** Line endings do not count: Git may change them on checkout */
const checksum = content =>
  createHash('sha256')
    .update(content.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')
    .digest('hex')

const checksums = (root, files) =>
  Object.fromEntries(files.map(file => [file, checksum(fs.readFileSync(path.join(root, file)))]))

/** Names of the packages that these TypeScript files import */
function importedPackages(root, files) {
  const names = new Set()
  for (const file of files.filter(name => name.endsWith('.ts'))) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (/^(\.|node:|@(core|shared|infrastructure|service)\/)/.test(fileName)) continue
      const name = fileName
        .split('/')
        .slice(0, fileName.startsWith('@') ? 2 : 1)
        .join('/')
      if (!builtinModules.includes(name) && !/^@(core|shared|infrastructure)$/.test(name)) {
        names.add(name)
      }
    }
  }
  return names
}

/** The run-time packages of these files, with the versions Kuybi asks for */
function packagesFor(root, files) {
  const { dependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const names = [...new Set([...importedPackages(root, files), ...IMPLICIT_PACKAGES])].sort()
  const unknown = names.filter(name => !dependencies[name])
  if (unknown.length) throw new Error(`Not in Kuybi's dependencies: ${unknown.join(', ')}`)
  return Object.fromEntries(names.map(name => [name, dependencies[name]]))
}

function manifestFor(root) {
  const files = baseFiles(root)
  return {
    about: 'Written by Kuybi (create:service, update:service). Do not edit.',
    format: 1,
    commit: git(root, 'rev-parse', 'HEAD'),
    packages: packagesFor(root, files),
    files: checksums(root, files)
  }
}

function readManifest(project) {
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(project, MANIFEST), 'utf8'))
  } catch {
    throw new UserError(`${project} has no readable ${MANIFEST}: was it made by create:service?`)
  }
  if (manifest.format !== 1) throw new UserError(`${MANIFEST} has an unknown format`)
  const outside = Object.keys({ ...manifest.files, ...manifest.unresolved }).find(
    file =>
      path.posix.normalize(file) !== file || !BASE_DIRS.some(dir => file.startsWith(`${dir}/`))
  )
  if (outside) throw new UserError(`${MANIFEST} names a file outside the base: ${outside}`)
  return manifest
}

const writeManifest = (project, manifest) =>
  fs.writeFileSync(path.join(project, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`)

/**
 * Decides about every base file from three checksums: as delivered last time, as it is in
 * the service, and as it is in Kuybi now.
 */
function planUpdate(delivered, current, latest) {
  const plan = { write: [], remove: [], conflicts: [], edited: [] }
  for (const file of [...new Set([...Object.keys(delivered), ...Object.keys(latest)])].sort()) {
    const [was, is, now] = [delivered[file], current[file], latest[file]]
    if (is === now) continue
    if (is === was) plan[now ? 'write' : 'remove'].push(file)
    else if (now === was) plan.edited.push(file)
    else plan.conflicts.push(file)
  }
  return plan
}

/** `items` with this value, or without the item when there is no value */
const withValue = (items, name, value) => {
  const { [name]: _, ...others } = items
  return value === undefined ? others : { ...others, [name]: value }
}

/**
 * What the service records after an update. For what still needs a person it keeps the old
 * checksum or version, so that the next update reports it again. `unresolved` says since
 * which Kuybi commit a file waits, and which version of it was reported.
 */
function nextManifest(before, after, { conflicts, packages }) {
  const next = { ...after }
  const unresolved = {}
  for (const file of conflicts) {
    next.files = withValue(next.files, file, before.files[file])
    const since = before.unresolved?.[file]?.since ?? before.commit
    unresolved[file] = { since, reported: after.files[file] ?? null }
  }
  for (const { name } of packages) {
    next.packages = withValue(next.packages, name, before.packages[name])
  }
  return conflicts.length ? { ...next, unresolved } : next
}

/** Records that a person dealt with these files and packages */
function resolveItems(manifest, names, packages) {
  const unknown = names.filter(name => !manifest.unresolved?.[name] && !packages[name])
  if (unknown.length) {
    throw new UserError(
      `Not waiting for you: ${unknown.join(', ')}. Run the update first, and use the names it lists`
    )
  }
  return names.reduce((current, name) => {
    const waiting = current.unresolved?.[name]
    if (!waiting) {
      return { ...current, packages: withValue(current.packages, name, packages[name]) }
    }
    const { unresolved, ...rest } = current
    const left = withValue(unresolved, name)
    const files = withValue(current.files, name, waiting.reported ?? undefined)
    return { ...rest, files, ...(Object.keys(left).length ? { unresolved: left } : {}) }
  }, manifest)
}

module.exports = {
  baseFiles,
  checksum,
  checksums,
  git,
  importedPackages,
  manifestFor,
  nextManifest,
  packagesFor,
  planUpdate,
  readManifest,
  repositoryFiles,
  resolveItems,
  UserError,
  writeManifest
}
