import { Module } from '@nestjs/common'
import { DatabaseModule } from '@app/database/database.module'
import { EmailModule } from '@infrastructure/email'

import { AttachmentsJobsModule } from '@modules/attachments'
import { AuditJobsModule } from '@modules/audit'
import { AuthJobsModule } from '@modules/auth'
import { PostTypesJobsModule } from '@modules/post-types'
import { StoriesJobsModule } from '@modules/stories'

import { workerModules } from '@core/app/base-modules'
import { EmailProcessor } from '@core/queues/processors/email.processor'

import configuration from './config/configuration'
import { validate } from './config/validation'

/**
 * Root module of the worker process (src/worker.ts). Each feature module
 * contributes its processors and schedulers through its own jobs module.
 */
@Module({
  imports: workerModules({ configuration, validate, database: DatabaseModule }, [
    EmailModule,
    AuthJobsModule,
    AttachmentsJobsModule,
    StoriesJobsModule,
    PostTypesJobsModule,
    AuditJobsModule
  ]),
  providers: [EmailProcessor]
})
export class QueueWorkerModule {}
