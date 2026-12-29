import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'

@Entity({ name: 'notes' })
@Index('IDX_NOTES_USER_CREATED', ['userId', 'createdAt'])
export class Note {
  @PrimaryGeneratedColumn('uuid')
  id: string

  /** The user's id in Kuybi. No foreign key: users live in another database. */
  @Column({ type: 'uuid' })
  userId: string

  @Column({ length: 200 })
  title: string

  @Column({ type: 'text' })
  body: string

  /** Counted by the worker after each change; null until then */
  @Column({ type: 'integer', nullable: true })
  wordCount: number | null

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date
}
