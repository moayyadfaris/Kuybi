import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'

import { DatabaseConfig, postgresOptions } from '@core/database/postgres-options'

import { ENTITIES } from './entities'

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        postgresOptions(config.getOrThrow<DatabaseConfig>('database'), {
          name: 'kuybi-service',
          entities: ENTITIES
        })
    })
  ]
})
export class DatabaseModule {}
