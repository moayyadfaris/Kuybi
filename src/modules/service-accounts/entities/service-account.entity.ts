import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'

import { ServiceSecret } from './service-secret.entity'

/**
 * Another service that may prove to others who it is (docs/adr/0015). The row of a deleted
 * account stays: others trust the name, so it must never come to mean a different service.
 */
@Entity({ name: 'service_accounts' })
export class ServiceAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ type: 'varchar', length: 40, unique: true })
  name: string

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null

  @Column({ type: 'boolean', default: true })
  isActive: boolean

  @OneToMany(() => ServiceSecret, secret => secret.account)
  secrets: ServiceSecret[]

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null
}
