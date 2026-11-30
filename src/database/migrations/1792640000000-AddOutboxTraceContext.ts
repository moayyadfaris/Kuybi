import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * outbox_messages.traceContext: the W3C trace context of the request that recorded the
 * job. The relay queues the job inside that context, so the job's spans in the worker
 * continue the request's trace instead of starting a new one.
 */
export class AddOutboxTraceContext1792640000000 implements MigrationInterface {
  name = 'AddOutboxTraceContext1792640000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "outbox_messages" ADD "traceContext" jsonb`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "outbox_messages" DROP COLUMN "traceContext"`)
  }
}
