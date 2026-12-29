import configuration from '@app/config/configuration'
import serviceConfiguration from '@service/config/configuration'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, sep } from 'path'

/**
 * Every key the code reads with configService.get('a.b') exists in the configuration() of
 * each edition that runs that code.
 * A key that does not exist returns the call's fallback forever, and its environment
 * variable does nothing: compression and the per-user session limit went unnoticed
 * that way.
 */
describe('configuration keys read by the code', () => {
  // Read from the environment by ConfigService, or present only when set (secrets)
  const OPTIONAL = new Set([
    'NODE_ENV',
    'auth.jwtSecret',
    'redis.password',
    's3.accessKeyId',
    's3.secretAccessKey',
    's3.sessionToken'
  ])
  const KEY = /\b(?:configService|config)\.(?:get|getOrThrow)(?:<[^>]+>)?\(\s*'([^']+)'/g

  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap(name => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) return sources(path)
      return path.endsWith('.ts') ? [path] : []
    })

  const SRC = join(__dirname, '../../../../src')
  const isIn = (file: string, folder: string) => file.startsWith(join(SRC, folder) + sep)
  const forService = (file: string) =>
    ['shared', 'core', 'infrastructure', 'service'].some(folder => isIn(file, folder))
  const forKuybi = (file: string) => !isIn(file, 'service') && !isIn(file, 'core/service-auth')

  it.each([
    ['Kuybi', configuration, forKuybi, 40],
    ['Kuybi Service', serviceConfiguration, forService, 20]
  ])('defines every key: %s', (_edition, load, runs, atLeast) => {
    const config = load() as Record<string, unknown>
    const files = sources(SRC).filter(runs)
    const read = new Set(
      files.flatMap(file => [...readFileSync(file, 'utf8').matchAll(KEY)].map(match => match[1]))
    )
    const missing = [...read].filter(
      key =>
        !OPTIONAL.has(key) &&
        key
          .split('.')
          .reduce<unknown>(
            (node, part) =>
              node && typeof node === 'object'
                ? (node as Record<string, unknown>)[part]
                : undefined,
            config
          ) === undefined
    )

    expect(read.size).toBeGreaterThan(atLeast)
    expect(missing).toEqual([])
  })
})
