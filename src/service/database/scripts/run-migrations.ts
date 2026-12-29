import { runMigrations } from '@core/database/run-migrations'

import { ServiceDataSource } from '../data-source'

void runMigrations(ServiceDataSource)
