#!/usr/bin/env node
/**
 * Brings this Kuybi's base into a project made by create:service:
 *
 *   git pull && npm run update:service -- ../orders [--force]
 *
 * It replaces only base files that the service did not edit, and commits nothing.
 */
const fs = require('node:fs')
const path = require('node:path')
const { isDeepStrictEqual, parseArgs } = require('node:util')
const {
  checksums,
  git,
  manifestFor,
  planUpdate,
  readManifest,
  UserError,
  writeManifest
} = require('./lib/service-project')

const succeeds = action => {
  try {
    action()
    return true
  } catch {
    return false
  }
}

function checkProject(root, project, manifest, force) {
  let status
  try {
    status = git(project, 'status', '--porcelain', '--', '.')
  } catch {
    throw new UserError(`${project} is not in a Git repository, so an update could not be undone`)
  }
  if (status) throw new UserError(`${project} has uncommitted work: commit it first`)
  if (
    !force &&
    !succeeds(() => git(root, 'merge-base', '--is-ancestor', manifest.commit, 'HEAD'))
  ) {
    throw new UserError(
      `The service comes from Kuybi ${manifest.commit.slice(0, 7)}, which this clone does not include: ` +
        'run git pull in Kuybi first (or add --force to go to this version anyway)'
    )
  }
}

/** Packages whose version changed in Kuybi, or that the base needs now */
function packageChanges(before, after, project) {
  const { dependencies = {} } = JSON.parse(
    fs.readFileSync(path.join(project, 'package.json'), 'utf8')
  )
  return Object.entries(after)
    .filter(([name, version]) => before[name] !== version && dependencies[name] !== version)
    .map(([name, version]) => ({ name, from: dependencies[name], to: version }))
}

function updateService(root, project, { force = false } = {}) {
  const before = readManifest(project)
  checkProject(root, project, before, force)

  const after = manifestFor(root)
  const known = [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])]
  const present = known.filter(file => fs.existsSync(path.join(project, file)))
  const plan = planUpdate(before.files, checksums(project, present), after.files)

  for (const file of plan.write) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true })
    fs.copyFileSync(path.join(root, file), path.join(project, file))
  }
  for (const file of plan.remove) fs.rmSync(path.join(project, file))
  const same = part => isDeepStrictEqual(before[part], after[part])
  if (!same('files') || !same('packages')) writeManifest(project, after)

  return {
    ...plan,
    from: before.commit,
    to: after.commit,
    packages: packageChanges(before.packages, after.packages, project),
    entities: [...plan.write, ...plan.remove, ...plan.conflicts].filter(file =>
      file.endsWith('.entity.ts')
    )
  }
}

function report(root, project, result) {
  const { write, remove, conflicts, edited, packages, entities, from, to } = result
  const lines = [`Kuybi ${from.slice(0, 7)} -> ${to.slice(0, 7)}`]
  const list = (title, items) => {
    if (items.length) lines.push('', title, ...items.map(item => `  ${item}`))
  }
  list('Updated:', write)
  list('Removed, because Kuybi removed them:', remove)
  list('Edited in the service and unchanged in Kuybi; left alone:', edited)
  list('CHANGED IN BOTH; left alone. Add these changes of Kuybi by hand:', conflicts)
  if (conflicts.length) {
    lines.push(
      `  See them with: git -C ${root} diff ${from.slice(0, 7)} ${to.slice(0, 7)} -- <file>`
    )
  }
  list(
    'Packages to change:',
    packages.map(({ name, from: old, to: version }) => `${name} ${old ?? '(new)'} -> ${version}`)
  )
  if (packages.length) {
    lines.push(`  npm install ${packages.map(({ name, to: v }) => `"${name}@${v}"`).join(' ')}`)
  }
  list('Tables of the base may have changed; add a migration:', entities)
  if (entities.length) {
    lines.push('  npm run migration:generate src/database/migrations/UpdateBase')
  }
  if (!write.length && !remove.length && !conflicts.length && !packages.length) {
    lines.push('', 'Nothing to update.')
  } else {
    lines.push('', `Next, in ${project}: npm run typecheck && npm run lint:check && npm test`)
    lines.push('Then look at "git diff" and commit.')
  }
  return lines.join('\n')
}

module.exports = { report, updateService }

if (require.main === module) {
  const root = path.resolve(__dirname, '..')
  try {
    let parsed
    try {
      parsed = parseArgs({ allowPositionals: true, options: { force: { type: 'boolean' } } })
    } catch (error) {
      throw new UserError(error.message)
    }
    const { values, positionals } = parsed
    if (positionals.length !== 1) {
      throw new UserError('Usage: npm run update:service -- <folder of the service> [--force]')
    }
    const project = path.resolve(process.env.INIT_CWD ?? process.cwd(), positionals[0])
    console.log(report(root, project, updateService(root, project, values)))
    if (git(root, 'status', '--porcelain', '--', 'src')) {
      console.warn('\nNote: src in Kuybi has changes that are not committed; they were copied too.')
    }
  } catch (error) {
    console.error(error instanceof UserError ? error.message : error)
    process.exitCode = 1
  }
}
