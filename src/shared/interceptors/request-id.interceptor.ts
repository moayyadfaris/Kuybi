import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common'
import { isRawPath } from '@shared/utils/raw-paths'
import { Request } from 'express'
import { Observable } from 'rxjs'
import { map } from 'rxjs/operators'

import { isBinaryResponse } from './binary-response'

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const httpContext = context.switchToHttp()
    const request = httpContext.getRequest<Request & { id?: string; requestId?: string }>()
    const requestId = request?.id || request?.requestId

    if (!requestId || isRawPath(request.url)) {
      return next.handle()
    }

    return next.handle().pipe(
      map(data => {
        // Spreading a StreamableFile would turn the download into a JSON object
        if (data && typeof data === 'object' && !Array.isArray(data) && !isBinaryResponse(data)) {
          if ('requestId' in data) {
            return data
          }
          return { ...data, requestId }
        }
        return data
      })
    )
  }
}
