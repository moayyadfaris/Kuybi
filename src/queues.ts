import { AttachmentQueueName, AttachmentQueues } from '@modules/attachments/jobs/attachments-queues'
import { AuditQueueName, AuditQueues } from '@modules/audit/jobs/audit-queues'
import { AuthQueueName, AuthQueues } from '@modules/auth/jobs/auth-queues'
import { ContentQueueName, ContentQueues } from '@modules/post-types/jobs/post-types-queues'
import { StoryQueueName, StoryQueues } from '@modules/stories/jobs/stories-queues'

import { QueueName } from '@core/queues/jobs/types'

/** The features' queues, registered in the API too so that /metrics shows their depth */
export const FEATURE_QUEUES = [
  AuthQueues,
  AttachmentQueues,
  StoryQueues,
  ContentQueues,
  AuditQueues
]

/** Every queue Kuybi uses (the dashboard) */
export const QUEUE_NAMES: string[] = [
  AuthQueueName,
  QueueName,
  AttachmentQueueName,
  StoryQueueName,
  ContentQueueName,
  AuditQueueName
].flatMap(names => Object.values(names))
