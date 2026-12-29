import { IdempotencyKey } from '../idempotency/idempotency-key.entity'
import { OutboxMessage } from '../outbox/outbox-message.entity'

/** The base's own tables; every application's entity list starts with them */
export const BASE_ENTITIES = [OutboxMessage, IdempotencyKey]
