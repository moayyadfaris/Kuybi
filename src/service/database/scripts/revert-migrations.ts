import { revertLastMigration } from '@core/database/run-migrations'

import { ServiceDataSource } from '../data-source'

void revertLastMigration(ServiceDataSource)
