import { DynamicModule, Global, Module } from '@nestjs/common'
import { PassportModule } from '@nestjs/passport'

import { AbilityGuard, AbilitySource } from '@core/authorization'

import { KuybiKeys } from './kuybi-keys'
import { LiveSessionGuard } from './live-session.guard'
import { ROLE_PERMISSIONS, RolePermissions, ServiceAbilities } from './service-abilities'
import { ServiceJwtStrategy } from './service-jwt.strategy'

/**
 * Sign-in for a service that trusts Kuybi's (docs/adr/0013). Global, so that every feature
 * can use JwtAuthGuard, AbilityGuard and RequireLiveSession.
 */
@Global()
@Module({})
export class ServiceAuthModule {
  static forRoot(permissions: RolePermissions): DynamicModule {
    return {
      module: ServiceAuthModule,
      imports: [PassportModule],
      providers: [
        { provide: ROLE_PERMISSIONS, useValue: permissions },
        KuybiKeys,
        ServiceJwtStrategy,
        ServiceAbilities,
        { provide: AbilitySource, useExisting: ServiceAbilities },
        AbilityGuard,
        LiveSessionGuard
      ],
      exports: [KuybiKeys, ServiceAbilities, AbilitySource, AbilityGuard, LiveSessionGuard]
    }
  }
}
