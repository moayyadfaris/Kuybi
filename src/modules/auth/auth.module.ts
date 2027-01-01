import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtModule } from '@nestjs/jwt'
import { PassportModule } from '@nestjs/passport'
import { TypeOrmModule } from '@nestjs/typeorm'
import { EmailModule } from '@infrastructure/email'

import { AclModule } from '@modules/acl'
import { AuditModule } from '@modules/audit'
import { UsersModule } from '@modules/users'

import { TokenKeyring } from '@core/auth'
import { SecurityModule } from '@core/security'

import { AuthController } from './controllers/auth.controller'
import { JwksController } from './controllers/jwks.controller'
import { PasswordController } from './controllers/password.controller'
import { RegistrationController } from './controllers/registration.controller'
import { SessionsController } from './controllers/sessions.controller'
import { PasswordHistory } from './entities/password-history.entity'
import { PasswordReset } from './entities/password-reset.entity'
import { Session } from './entities/session.entity'
import { AuthQueues } from './jobs/auth-queues'
import { UserCredentialsResetListener } from './listeners/user-credentials-reset.listener'
import { PasswordHistoryRepository } from './repositories/password-history.repository'
import { PasswordResetRepository } from './repositories/password-reset.repository'
import { SessionRepository } from './repositories/session.repository'
import { authMetricsProviders } from './services/auth-metrics.service'
import { PasswordPolicyService } from './services/password-policy.service'
import { PasswordResetService } from './services/password-reset.service'
import { PasswordStrengthService } from './services/password-strength.service'
import { RegistrationService } from './services/registration.service'
import { JwtStrategy } from './strategies/jwt.strategy'
import {
  AccessTokenService,
  AccountLockoutService,
  AuthService,
  PasswordChangeService,
  SessionsService,
  TokenBlacklistService
} from './services'

@Module({
  imports: [
    AclModule,
    UsersModule,
    SecurityModule,
    EmailModule,
    AuditModule,
    TypeOrmModule.forFeature([Session, PasswordReset, PasswordHistory]),
    AuthQueues,
    PassportModule,
    // AccessTokenService passes the key and the lifetime with each token
    JwtModule.register({})
  ],
  controllers: [
    AuthController,
    RegistrationController,
    PasswordController,
    SessionsController,
    JwksController
  ],
  providers: [
    {
      provide: TokenKeyring,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        TokenKeyring.load({
          file: configService.get<string>('auth.jwtKeysFile'),
          activeKey: configService.get<string>('auth.jwtActiveKey')
        })
    },
    AuthService,
    ...authMetricsProviders,
    PasswordPolicyService,
    AccessTokenService,
    PasswordChangeService,
    SessionsService,
    TokenBlacklistService,
    AccountLockoutService,
    RegistrationService,
    PasswordResetService,
    PasswordStrengthService,
    JwtStrategy,
    UserCredentialsResetListener,
    SessionRepository,
    PasswordResetRepository,
    PasswordHistoryRepository
  ],
  // For AuthJobsModule's processors, and TokenKeyring for the tokens of services
  exports: [
    SessionsService,
    AccountLockoutService,
    PasswordResetService,
    SessionRepository,
    TokenKeyring
  ]
})
export class AuthModule {}
