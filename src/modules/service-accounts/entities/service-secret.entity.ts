import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn
} from 'typeorm'

import { ServiceAccount } from './service-account.entity'

/** A secret of a service account. Two can exist at once, so that one can replace the other. */
@Entity({ name: 'service_secrets' })
export class ServiceSecret {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Index()
  @Column({ type: 'uuid' })
  accountId: string

  @ManyToOne(() => ServiceAccount, account => account.secrets, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'accountId' })
  account: ServiceAccount

  /** Never selected by accident */
  @Column({ type: 'varchar', length: 100, select: false })
  hash: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date

  /** To the minute: tells whether a replaced secret can be removed */
  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null
}
