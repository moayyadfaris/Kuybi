import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import type { Request, Response } from 'express'

import { hashTokenSecret, verifyTokenSecret } from '@core/security'

/** Lets everyone read /metrics, or only who sends METRICS_TOKEN when it is set */
@Injectable()
export class MetricsTokenGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const token = this.config.get<string>('metrics.token')
    if (!token) return true

    const http = context.switchToHttp()
    const sent = /^Bearer +(\S+)$/i.exec(http.getRequest<Request>().headers.authorization ?? '')
    // Compares hashes, so the time it takes says nothing about the token
    if (sent && (await verifyTokenSecret(sent[1], hashTokenSecret(token)))) return true

    http.getResponse<Response>().setHeader('WWW-Authenticate', 'Bearer')
    throw new UnauthorizedException('Send the METRICS_TOKEN as a bearer token')
  }
}
