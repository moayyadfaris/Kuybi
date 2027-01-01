import { MigrationInterface, QueryRunner } from 'typeorm'

/** Services that may prove to other services who they are (docs/adr/0015) */
export class AddServiceAccounts1798800000000 implements MigrationInterface {
  name = 'AddServiceAccounts1798800000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "permissions_subject_enum" ADD VALUE IF NOT EXISTS 'ServiceAccount'`
    )
    await queryRunner.query(`
      CREATE TABLE "service_accounts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(40) NOT NULL,
        "description" character varying(255),
        "isActive" boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_service_accounts_name" UNIQUE ("name"),
        CONSTRAINT "PK_service_accounts" PRIMARY KEY ("id")
      )`)
    await queryRunner.query(`
      CREATE TABLE "service_secrets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "accountId" uuid NOT NULL,
        "hash" character varying(100) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "lastUsedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_service_secrets" PRIMARY KEY ("id"),
        CONSTRAINT "FK_1560386778b4251ba69a5477994" FOREIGN KEY ("accountId")
          REFERENCES "service_accounts"("id") ON DELETE CASCADE
      )`)
    await queryRunner.query(
      `CREATE INDEX "IDX_1560386778b4251ba69a547799" ON "service_secrets" ("accountId")`
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "service_secrets"`)
    await queryRunner.query(`DROP TABLE "service_accounts"`)
    // PostgreSQL cannot remove a value from an enum. Unused, it does no harm; the permission
    // goes, because older code does not know its subject.
    await queryRunner.query(
      `DELETE FROM "role_permissions" WHERE "permissionId" IN
         (SELECT "id" FROM "permissions" WHERE "subject"::text = 'ServiceAccount')`
    )
    await queryRunner.query(`DELETE FROM "permissions" WHERE "subject"::text = 'ServiceAccount'`)
  }
}
