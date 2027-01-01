import { Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { TypeOrmModule } from '@nestjs/typeorm'

import { AclModule } from '@modules/acl'
import { AuditModule } from '@modules/audit'
import { AuthModule } from '@modules/auth'

import { ServiceAccountsController } from './controllers/service-accounts.controller'
import { ServiceTokenController } from './controllers/service-token.controller'
import { ServiceAccountRepository } from './repositories/service-account.repository'
import { ServiceAccountsService } from './services/service-accounts.service'
import { ServiceTokenService } from './services/service-token.service'
import { serviceTokenMetricsProviders } from './services/service-token-metrics.service'
import { ServiceAccount, ServiceSecret } from './entities'

/** Lets other services prove who they are, without a person (docs/adr/0015) */
@Module({
  imports: [
    AclModule,
    AuditModule,
    // The keys that sign tokens
    AuthModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([ServiceAccount, ServiceSecret])
  ],
  controllers: [ServiceAccountsController, ServiceTokenController],
  providers: [
    ServiceAccountRepository,
    ServiceAccountsService,
    ServiceTokenService,
    ...serviceTokenMetricsProviders
  ]
})
export class ServiceAccountsModule {}
