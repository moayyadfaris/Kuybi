import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'

import { DatabaseConfig, postgresOptions } from '@core/database/postgres-options'

import { ENTITIES } from './entities'

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        postgresOptions(configService.getOrThrow<DatabaseConfig>('database'), {
          name: 'kuybi',
          entities: ENTITIES
        })
    })
  ]
})
export class DatabaseModule {}
