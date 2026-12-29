import { DataSource } from 'typeorm'

import { withMigrationLock } from './migration-lock'

/** Applies pending migrations; for a command-line script (prints, sets the exit code) */
export const runMigrations = (dataSource: DataSource) =>
  asScript(dataSource, 'Migrations executed successfully', 'Failed to run migrations', () =>
    // One transaction per migration, so a migration can opt out (transaction = false)
    // to build indexes CONCURRENTLY
    dataSource.runMigrations({ transaction: 'each' })
  )

/** Reverts the last migration; for a command-line script */
export const revertLastMigration = (dataSource: DataSource) =>
  asScript(
    dataSource,
    'Last migration reverted successfully',
    'Failed to revert migration',
    async () =>
      dataSource.undoLastMigration({ transaction: await transactionModeForLast(dataSource) })
  )

async function asScript(
  dataSource: DataSource,
  done: string,
  failed: string,
  work: () => Promise<unknown>
): Promise<void> {
  try {
    await dataSource.initialize()
    // One run at a time: deploys starting together must not apply a migration twice
    await withMigrationLock(dataSource, work)
    console.log(done)
  } catch (error) {
    console.error(failed, error)
    process.exitCode = 1
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy()
  }
}

/**
 * TypeORM's undoLastMigration ignores a migration's own `transaction = false` and wraps
 * down() in a transaction anyway, which breaks DROP/CREATE INDEX CONCURRENTLY. Pick the
 * mode from the migration being reverted.
 */
async function transactionModeForLast(dataSource: DataSource): Promise<'each' | 'none'> {
  const [last] = await dataSource.query(
    `SELECT "name" FROM "migrations" ORDER BY "timestamp" DESC LIMIT 1`
  )
  const migration = dataSource.migrations.find(m => m.name === last?.name)
  return migration?.transaction === false ? 'none' : 'each'
}
