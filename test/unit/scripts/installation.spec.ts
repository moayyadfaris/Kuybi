import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const installation = require(resolve(__dirname, '../../../scripts/lib/installation.js'))

describe('setup and doctor: what is installed', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'installation-'))
    mkdirSync(join(root, 'node_modules'))
    writeFileSync(join(root, '.nvmrc'), '24\n')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const lock = (file: string, packages: Record<string, object>) =>
    writeFileSync(join(root, file), JSON.stringify({ packages }))

  it('accepts any release of the Node.js version in .nvmrc, and no other version', () => {
    expect(installation.nodeProblem(root, '24.0.1')).toBeUndefined()
    expect(installation.nodeProblem(root, '22.12.0')).toContain('needs Node.js 24')
    expect(installation.nodeProblem(root, '2.4.0')).toContain('needs Node.js 24')
  })

  it('lists missing and outdated packages, but not optional ones for another system', () => {
    lock('package-lock.json', {
      '': { version: '0.1.1' },
      'node_modules/same': { version: '1.0.0' },
      'node_modules/@scope/old': { version: '2.0.0' },
      'node_modules/same/node_modules/missing': { version: '1.0.0' },
      'node_modules/for-windows': { version: '1.0.0', optional: true }
    })
    lock('node_modules/.package-lock.json', {
      'node_modules/same': { version: '1.0.0' },
      'node_modules/@scope/old': { version: '1.0.0' }
    })
    expect(installation.outdatedPackages(root)).toEqual(['@scope/old', 'missing'])
  })

  it('lists everything before npm ci', () => {
    lock('package-lock.json', { 'node_modules/a': { version: '1.0.0' } })
    expect(installation.outdatedPackages(root)).toEqual(['a'])
  })
})
