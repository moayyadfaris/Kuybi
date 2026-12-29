import { DynamicModule, Module, Type } from '@nestjs/common'
import { TerminusModule } from '@nestjs/terminus'

import { QueuesModule } from '../queues/queues.module'

import { DEPENDENCY_CHECKS, DependencyCheck } from './dependency-check'
import { HealthController } from './health.controller'

/** /health, /health/ready and /health/live (CacheService comes from the global cache module) */
@Module({
  imports: [TerminusModule, QueuesModule],
  controllers: [HealthController],
  providers: [{ provide: DEPENDENCY_CHECKS, useValue: [] }]
})
export class HealthModule {
  /** Adds checks; `imports` provide what they inject */
  static with(
    checks: Type<DependencyCheck>[],
    imports: DynamicModule['imports'] = []
  ): DynamicModule {
    return {
      module: HealthModule,
      imports,
      providers: [
        ...checks,
        {
          provide: DEPENDENCY_CHECKS,
          inject: checks,
          useFactory: (...instances: DependencyCheck[]) => instances
        }
      ]
    }
  }
}
