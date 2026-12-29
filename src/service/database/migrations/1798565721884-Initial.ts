import { MigrationInterface, QueryRunner } from 'typeorm'

export class Initial1798565721884 implements MigrationInterface {
  name = 'Initial1798565721884'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "notes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "title" character varying(200) NOT NULL, "body" text NOT NULL, "wordCount" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_af6206538ea96c4e77e9f400c3d" PRIMARY KEY ("id"))`
    )
    await queryRunner.query(
      `CREATE INDEX "IDX_NOTES_USER_CREATED" ON "notes"  ("userId", "createdAt") `
    )
    await queryRunner.query(
      `CREATE TABLE "idempotency_keys" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "scope" character varying(300) NOT NULL, "key" character varying(255) NOT NULL, "requestHash" character varying(64) NOT NULL, "status" character varying(20) NOT NULL DEFAULT 'in_progress', "responseStatus" integer, "responseBody" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lockedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lockId" uuid NOT NULL DEFAULT uuid_generate_v4(), "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_8ad20779ad0411107a56e53d0f6" PRIMARY KEY ("id"))`
    )
    await queryRunner.query(
      `CREATE INDEX "IDX_idempotency_keys_expires_at" ON "idempotency_keys"  ("expiresAt") `
    )
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_idempotency_keys_scope_key" ON "idempotency_keys"  ("scope", "key") `
    )
    await queryRunner.query(
      `CREATE TABLE "outbox_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "queue" character varying(100) NOT NULL, "jobName" character varying(100) NOT NULL, "payload" jsonb NOT NULL, "jobOptions" jsonb NOT NULL DEFAULT '{}', "traceContext" jsonb, "status" character varying(20) NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT '0', "availableAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lastError" text, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "dispatchedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_0171348f527c64b137e4d4f5b66" PRIMARY KEY ("id"))`
    )
    await queryRunner.query(
      `CREATE INDEX "IDX_outbox_messages_pending" ON "outbox_messages"  ("availableAt") WHERE "status" = 'pending'`
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_outbox_messages_pending"`)
    await queryRunner.query(`DROP TABLE "outbox_messages"`)
    await queryRunner.query(`DROP INDEX "public"."UQ_idempotency_keys_scope_key"`)
    await queryRunner.query(`DROP INDEX "public"."IDX_idempotency_keys_expires_at"`)
    await queryRunner.query(`DROP TABLE "idempotency_keys"`)
    await queryRunner.query(`DROP INDEX "public"."IDX_NOTES_USER_CREATED"`)
    await queryRunner.query(`DROP TABLE "notes"`)
  }
}
