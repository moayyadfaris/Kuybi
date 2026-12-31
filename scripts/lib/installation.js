/** What can be checked before the packages are installed, with Node.js alone */
const fs = require('node:fs')
const path = require('node:path')

/** Undefined, or what to do about the version of Node.js */
function nodeProblem(root, version = process.versions.node) {
  const wanted = fs.readFileSync(path.join(root, '.nvmrc'), 'utf8').trim()
  if (version.split('.')[0] === wanted) return undefined
  return `Kuybi needs Node.js ${wanted}, and this is ${version}. With nvm: nvm install && nvm use`
}

/** Packages that are missing, or installed in another version than package-lock.json says */
function outdatedPackages(root) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')).packages
  const wanted = read('package-lock.json')
  let installed = {}
  try {
    installed = read('node_modules/.package-lock.json')
  } catch {
    // Nothing is installed
  }
  return Object.entries(wanted)
    .filter(([location, { version, optional, link }]) => {
      const found = installed[location]
      // The project itself; and optional packages are often for another system
      if (!location || link || (optional && !found)) return false
      return found?.version !== version
    })
    .map(([location]) => location.slice(location.lastIndexOf('node_modules/') + 13))
}

module.exports = { nodeProblem, outdatedPackages }
