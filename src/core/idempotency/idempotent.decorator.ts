import { applyDecorators, UseInterceptors } from '@nestjs/common'
import { ApiHeader } from '@nestjs/swagger'

import { IdempotencyInterceptor } from './idempotency.interceptor'

/**
 * Accept an Idempotency-Key header on this route (see IdempotencyInterceptor). The
 * module that declares the controller must import IdempotencyModule.
 *
 * The service behind it must save its work through IdempotentWork.once, or a repeat after a
 * failure does the work again.
 */
export function Idempotent(): MethodDecorator {
  return applyDecorators(
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Unique key (e.g. a UUID) for safely retrying this request; retries with the same key and body return the original result'
    })
  )
}
