import { envFile } from '@shared/utils/environment'
import { config as loadEnv } from 'dotenv'
import * as path from 'path'
import { DataSource } from 'typeorm'

import { postgresOptions } from '@core/database/postgres-options'

import configuration from '../config/configuration'

import { ENTITIES } from './entities'

loadEnv({ path: envFile() })

/** Migrations: the app's connection settings, migration session limits */
export const ServiceDataSource = new DataSource({
  ...postgresOptions(
    configuration().database,
    { name: 'kuybi-service', entities: ENTITIES },
    'migrations'
  ),
  // Resolved next to this file, so it works from src (ts-node) and from dist (node)
  migrations: [path.join(__dirname, 'migrations', '*.{ts,js}')],
  migrationsTableName: 'migrations'
})
