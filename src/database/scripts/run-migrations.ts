import { runMigrations } from '@core/database/run-migrations'

import { AppDataSource } from '../data-source'

void runMigrations(AppDataSource)
