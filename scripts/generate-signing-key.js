/**
 * Adds a new signing key for shared sign-in to a key file (docs/adr/0013), creating the
 * file if needed: npm run keys:generate -- [file]
 */
const { generateKeyPairSync, randomBytes } = require('node:crypto')
const { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')

const file = resolve(process.argv[2] ?? 'keys/access-token-keys.json')

let keys = []
if (existsSync(file)) {
  try {
    keys = JSON.parse(readFileSync(file, 'utf8')).keys
  } catch {
    keys = undefined
  }
  if (!Array.isArray(keys)) {
    console.error(`${file} exists but is not a key file; nothing was changed`)
    process.exit(1)
  }
}

const kid = `${new Date().toISOString().slice(0, 10)}-${randomBytes(3).toString('hex')}`
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
keys.push({ kid, ...privateKey.export({ format: 'jwk' }) })

// Readable by its owner only, and replaced in one step: a crash cannot leave half a file
mkdirSync(dirname(file), { recursive: true })
const temporary = `${file}.${process.pid}.tmp`
writeFileSync(temporary, `${JSON.stringify({ keys }, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
renameSync(temporary, file)

console.log(`Added key ${kid} to ${file}

This file can sign in as anyone: store it as a secret, never commit it.

1. Deploy with JWT_KEYS_FILE=${file} on every instance (keep JWT_ACTIVE_KEY as it is).
2. Wait 10 minutes, so that services fetch the new public key.
3. Deploy with JWT_ACTIVE_KEY=${kid}.

To retire an older key, remove it from the file once its last tokens have expired.`)
