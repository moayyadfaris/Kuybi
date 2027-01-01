import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard } from '@nestjs/throttler'

import { apiModules } from '@core/app/base-modules'
import { HealthModule } from '@core/health/health.module'
import { KuybiKeysCheck, ServiceAuthModule } from '@core/service-auth'

import { permissions, servicePermissions } from './auth/permissions'
import configuration from './config/configuration'
import { validate } from './config/validation'
import { DatabaseModule } from './database/database.module'
import { NotesModule } from './modules/notes/notes.module'

/** Root module of the service's API (main.ts): add your features to the list */
@Module({
  imports: apiModules({ configuration, validate, database: DatabaseModule }, [
    ServiceAuthModule.forRoot(permissions, servicePermissions),
    HealthModule.with([KuybiKeysCheck]),
    NotesModule
  ]),
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }]
})
export class AppModule {}
