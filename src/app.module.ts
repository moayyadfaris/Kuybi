import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard } from '@nestjs/throttler'
import { DatabaseModule } from '@app/database/database.module'
import { EmailModule } from '@infrastructure/email'

import { AclModule } from '@modules/acl'
import { AttachmentsModule } from '@modules/attachments'
import { S3HealthIndicator } from '@modules/attachments/health/s3.health'
import { AuditModule } from '@modules/audit'
import { AuthModule } from '@modules/auth'
import { CategoriesModule } from '@modules/categories'
import { CountriesModule } from '@modules/countries'
import { PostTypesModule } from '@modules/post-types'
import { ServiceAccountsModule } from '@modules/service-accounts'
import { StoriesModule } from '@modules/stories'
import { TagsModule } from '@modules/tags'
import { UsersModule } from '@modules/users'
import { WebModule } from '@modules/web'

import { apiModules } from '@core/app/base-modules'
import { HealthModule } from '@core/health/health.module'

import configuration from './config/configuration'
import { validate } from './config/validation'
import { FEATURE_QUEUES } from './queues'

/** Root module of Kuybi's API (src/main.ts) */
@Module({
  imports: apiModules({ configuration, validate, database: DatabaseModule }, [
    ...FEATURE_QUEUES,
    EmailModule,
    HealthModule.with([S3HealthIndicator]),
    UsersModule,
    AuthModule,
    CountriesModule,
    CategoriesModule,
    AttachmentsModule,
    TagsModule,
    StoriesModule,
    AclModule,
    AuditModule,
    PostTypesModule,
    ServiceAccountsModule,
    WebModule
  ]),
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard
    }
  ]
})
export class AppModule {}
