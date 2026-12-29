import { revertLastMigration } from '@core/database/run-migrations'

import { AppDataSource } from '../data-source'

void revertLastMigration(AppDataSource)
