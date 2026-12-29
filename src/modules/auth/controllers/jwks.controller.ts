import { Controller, Get, Header } from '@nestjs/common'
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { JWKS_PATH } from '@shared/utils/raw-paths'

import { TokenKeyring } from '@core/auth'

/** The public keys other services check access tokens with */
@ApiTags('auth')
@Controller()
export class JwksController {
  constructor(private readonly keyring: TokenKeyring) {}

  @Get(JWKS_PATH)
  // Every instance of every service fetches it, often from one address
  @SkipThrottle()
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({
    summary: 'Public keys for checking access tokens',
    description: 'A JWK set (RFC 7517). Empty while shared sign-in is off.'
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['keys'],
      properties: {
        keys: {
          type: 'array',
          items: {
            type: 'object',
            required: ['kid', 'kty', 'crv', 'x', 'y', 'use', 'alg'],
            properties: {
              kid: { type: 'string' },
              kty: { type: 'string', enum: ['EC'] },
              crv: { type: 'string', enum: ['P-256'] },
              x: { type: 'string' },
              y: { type: 'string' },
              use: { type: 'string', enum: ['sig'] },
              alg: { type: 'string', enum: ['ES256'] }
            }
          }
        }
      }
    }
  })
  keys() {
    return this.keyring.jwks()
  }
}
