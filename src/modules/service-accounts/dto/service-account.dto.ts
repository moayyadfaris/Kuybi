import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { SERVICE_NAME_MAX_LENGTH, SERVICE_NAME_PATTERN } from '@shared/utils/service-name'
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator'

import { ServiceAccount, ServiceSecret } from '../entities'

export class CreateServiceAccountDto {
  @ApiProperty({
    description: 'Lowercase letters, digits and single dashes. It can never be changed.',
    example: 'orders',
    maxLength: SERVICE_NAME_MAX_LENGTH
  })
  @IsString()
  @MaxLength(SERVICE_NAME_MAX_LENGTH)
  @Matches(SERVICE_NAME_PATTERN, {
    message: 'name must be lowercase letters, digits and single dashes, starting with a letter'
  })
  name: string

  @ApiPropertyOptional({ example: 'Takes orders and sends invoices', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string
}

export class UpdateServiceAccountDto {
  @ApiPropertyOptional({
    description: 'false stops the service: it gets no more tokens, and old ones end in 10 minutes'
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string
}

export class ServiceSecretDto {
  @ApiProperty({ format: 'uuid' })
  id: string

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ nullable: true, type: Date, description: 'To the minute; null: never used' })
  lastUsedAt: Date | null

  static from({ id, createdAt, lastUsedAt }: ServiceSecret): ServiceSecretDto {
    return { id, createdAt, lastUsedAt }
  }
}

export class NewServiceSecretDto extends ServiceSecretDto {
  @ApiProperty({ description: 'Shown this once: Kuybi keeps only a hash of it' })
  secret: string
}

export class ServiceAccountDto {
  @ApiProperty({ example: 'orders' })
  name: string

  @ApiProperty({ nullable: true, type: String })
  description: string | null

  @ApiProperty()
  isActive: boolean

  @ApiProperty()
  createdAt: Date

  @ApiProperty({ type: [ServiceSecretDto] })
  secrets: ServiceSecretDto[]

  static from(account: ServiceAccount): ServiceAccountDto {
    const { name, description, isActive, createdAt, secrets } = account
    return { name, description, isActive, createdAt, secrets: secrets.map(ServiceSecretDto.from) }
  }
}

export class NewServiceAccountDto extends ServiceAccountDto {
  @ApiProperty({ description: 'Shown this once: Kuybi keeps only a hash of it' })
  secret: string
}
