import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { IdempotencyInterceptor } from './idempotency.interceptor'
import { IdempotencyService } from './idempotency.service'
import { IdempotencyKey } from './idempotency-key.entity'
import { IdempotentWork } from './idempotent-work.service'

@Module({
  imports: [TypeOrmModule.forFeature([IdempotencyKey])],
  providers: [IdempotencyService, IdempotentWork, IdempotencyInterceptor],
  exports: [IdempotencyService, IdempotentWork, IdempotencyInterceptor]
})
export class IdempotencyModule {}
