import { BullModule } from '@nestjs/bullmq'

export enum AuditQueueName {
  AUDIT_RETENTION = 'audit-retention-queue'
}

export const AuditQueues = BullModule.registerQueue({
  name: AuditQueueName.AUDIT_RETENTION,
  defaultJobOptions: { attempts: 2 }
})

export enum AuditRetentionJobType {
  PURGE_EXPIRED = 'purge-expired-audit-logs'
}
