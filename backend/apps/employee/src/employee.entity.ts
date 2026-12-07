import { Role, TimestampedEntity } from '@app/common';
import {
  Column,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('employees')
export class Employee extends TimestampedEntity {
  @PrimaryGeneratedColumn({ unsigned: true })
  id!: number;

  @Column({ name: 'employee_code', length: 20, unique: true })
  employeeCode!: string;

  @Column({ name: 'full_name', length: 100 })
  fullName!: string;

  @Column({ length: 100, unique: true })
  email!: string;

  @Column({ name: 'password_hash', length: 100, select: false })
  passwordHash!: string;

  /** Tokens issued before this moment are refused (null: never changed). */
  @Column({
    name: 'password_changed_at',
    type: 'datetime',
    precision: 3,
    nullable: true,
  })
  passwordChangedAt!: Date | null;

  @Column({ type: 'enum', enum: Role, default: Role.EMPLOYEE })
  role!: Role;

  @Column({ length: 100 })
  position!: string;

  @Column({ length: 100 })
  department!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  @Column({ name: 'is_active', default: true })
  isActive!: boolean;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'datetime',
    precision: 3,
    select: false,
  })
  deletedAt!: Date | null;
}
