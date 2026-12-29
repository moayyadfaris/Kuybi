import { BullModule } from '@nestjs/bullmq'
import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'

import { OutboxModule } from '@core/outbox'
import { QueueName } from '@core/queues/jobs/types'

import { EmailQueueTestController } from './controllers/email-queue-test.controller'
import { EmailTestController } from './controllers/email-test.controller'
import { EmailService } from './services/email.service'
import { EmailJobHandlers } from './services/email-job-handlers'
import { EmailQueueService } from './services/email-queue.service'
import { EmailTemplateService } from './services/email-template.service'

@Module({
  imports: [
    ConfigModule,
    OutboxModule,
    BullModule.registerQueue({
      name: QueueName.EMAIL,
      defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5000 } }
    })
  ],
  controllers: [EmailTestController, EmailQueueTestController],
  providers: [EmailJobHandlers, EmailService, EmailTemplateService, EmailQueueService],
  exports: [BullModule, EmailJobHandlers, EmailService, EmailTemplateService, EmailQueueService]
})
export class EmailModule {}
