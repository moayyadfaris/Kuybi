import configuration from '@app/config/configuration'
import { validate } from '@app/config/validation'
import { errorMessage } from '@shared/utils/error.util'

import { TokenKeyring } from '@core/auth/token-keyring'

import { AppDataSource } from '../data-source'

/**
 * What only the application's own code knows about its settings and tables, as one line of
 * JSON for scripts/doctor.js. Reads only, and never prints a value of a setting.
 */
async function main() {
  const settings = configuration()
  const facts = {
    problems: settingsProblems(settings.auth),
    s3: settings.s3.configured,
    smtp: settings.email.smtp.configured,
    pendingMigrations: await pendingMigrations()
  }
  console.log(`FACTS ${JSON.stringify(facts)}`)
}

/** What would stop the application from starting */
function settingsProblems(auth: ReturnType<typeof configuration>['auth']): string[] {
  const problems: string[] = []
  const attempt = (check: () => unknown) => {
    try {
      check()
    } catch (error) {
      problems.push(errorMessage(error))
    }
  }
  attempt(() => validate({ ...process.env }))
  attempt(() => TokenKeyring.load({ file: auth.jwtKeysFile, activeKey: auth.jwtActiveKey }))
  if (!auth.jwtSecret) problems.push('JWT_SECRET is missing')
  return problems
}

/** Undefined when the database cannot be read; the doctor finds out why by itself */
async function pendingMigrations(): Promise<string[] | undefined> {
  try {
    await AppDataSource.initialize()
    // Not showMigrations(): it creates the migrations table
    const [{ found }] = await AppDataSource.query(
      `SELECT to_regclass('migrations') IS NOT NULL AS found`
    )
    const rows: { name: string }[] = found
      ? await AppDataSource.query('SELECT name FROM migrations')
      : []
    const applied = new Set(rows.map(row => row.name))
    return AppDataSource.migrations
      .map(migration => migration.name ?? migration.constructor.name)
      .filter(name => !applied.has(name))
  } catch {
    return undefined
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  }
}

void main()
