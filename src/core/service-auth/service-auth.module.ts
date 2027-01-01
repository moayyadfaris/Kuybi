import { DynamicModule, Global, Module } from '@nestjs/common'
import { PassportModule } from '@nestjs/passport'

import { AbilityGuard, AbilitySource } from '@core/authorization'

import { KuybiKeys } from './kuybi-keys'
import { LiveSessionGuard } from './live-session.guard'
import { ROLE_PERMISSIONS, RolePermissions, ServiceAbilities } from './service-abilities'
import { ServiceJwtStrategy } from './service-jwt.strategy'
import { SERVICE_PERMISSIONS, ServicePermissions } from './service-route'
import { ServiceTokenStrategy } from './service-token.strategy'

/**
 * Sign-in for a service that trusts Kuybi's (docs/adr/0013), and for calls from
 * other services (docs/adr/0015). Global, so that every feature can use JwtAuthGuard,
 * AbilityGuard, RequireLiveSession and ServiceRoute.
 */
@Global()
@Module({})
export class ServiceAuthModule {
  /** `permissions` for people, by role; `servicePermissions` for other services, by name */
  static forRoot(
    permissions: RolePermissions,
    servicePermissions: ServicePermissions = {}
  ): DynamicModule {
    return {
      module: ServiceAuthModule,
      imports: [PassportModule],
      providers: [
        { provide: ROLE_PERMISSIONS, useValue: permissions },
        { provide: SERVICE_PERMISSIONS, useValue: servicePermissions },
        KuybiKeys,
        ServiceJwtStrategy,
        ServiceTokenStrategy,
        ServiceAbilities,
        { provide: AbilitySource, useExisting: ServiceAbilities },
        AbilityGuard,
        LiveSessionGuard
      ],
      exports: [
        SERVICE_PERMISSIONS,
        KuybiKeys,
        ServiceAbilities,
        AbilitySource,
        AbilityGuard,
        LiveSessionGuard
      ]
    }
  }
}
