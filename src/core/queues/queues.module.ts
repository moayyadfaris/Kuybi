import { BullModule } from '@nestjs/bullmq'
import { Module } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { DiscoveryModule } from '@nestjs/core'
import { BullMQOtel } from 'bullmq-otel'

import { queueConfig, queueConnectionOptions } from './config/queue.config'
import { QueueName } from './jobs/types'
import { QueueMetrics } from './queue-metrics'

/**
 * Queues Module
 *
 * The BullMQ connection and the dead-letter queue. Imported by both the API (producers)
 * and the worker (processors); features register their own queues.
 */
@Module({
  imports: [
    ConfigModule,
    DiscoveryModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        // The app's Redis settings (configuration.ts), on the queue database
        connection: {
          host: configService.getOrThrow<string>('redis.host'),
          port: configService.getOrThrow<number>('redis.port'),
          password: configService.get<string>('redis.password'),
          db: configService.getOrThrow<number>('redis.queueDb'),
          ...queueConnectionOptions
        },
        // Applications sharing this Redis must not run each other's jobs (APP_NAMESPACE)
        prefix: configService.get<string>('redis.queuePrefix', 'bull'),
        defaultJobOptions: queueConfig.defaultJobOptions,
        // Producer and consumer spans; the trace context travels inside each job, so a
        // job's spans in the worker join the trace of the request that queued it
        telemetry: new BullMQOtel({ tracerName: 'kuybi-queues' })
      }),
      inject: [ConfigService]
    }),
    // Jobs that failed their last attempt (BaseProcessor); kept until handled by hand
    BullModule.registerQueue({
      name: QueueName.DEAD_LETTER,
      defaultJobOptions: { attempts: 1, removeOnComplete: false, removeOnFail: false }
    })
  ],
  providers: [QueueMetrics],
  exports: [BullModule]
})
export class QueuesModule {}
