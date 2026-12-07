import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tokens issued before this moment are refused, so changing a password ends other sessions. */
export class AddPasswordChangedAt1765100000000 implements MigrationInterface {
  name = 'AddPasswordChangedAt1765100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE employees ADD COLUMN password_changed_at DATETIME(3) NULL AFTER password_hash',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE employees DROP COLUMN password_changed_at',
    );
  }
}
