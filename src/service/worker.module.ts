import { Module } from '@nestjs/common'

import { workerModules } from '@core/app/base-modules'

import configuration from './config/configuration'
import { validate } from './config/validation'
import { DatabaseModule } from './database/database.module'
import { NotesJobsModule } from './modules/notes/notes.module'

/** Root module of the service's worker (worker.ts): add your features' jobs to the list */
@Module({
  imports: workerModules({ configuration, validate, database: DatabaseModule }, [NotesJobsModule])
})
export class WorkerModule {}
