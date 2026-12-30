import { MigrationInterface, QueryRunner } from 'typeorm'

/** idempotency_keys.work: what a request already saved, so that a repeat does not do it again */
export class AddIdempotencyWork1798700000000 implements MigrationInterface {
  name = 'AddIdempotencyWork1798700000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "idempotency_keys" ADD "work" jsonb NOT NULL DEFAULT '{}'`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "idempotency_keys" DROP COLUMN "work"`)
  }
}
