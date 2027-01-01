import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { EntityManager, Repository } from 'typeorm'

import { CacheService } from '@core/cache/services/cache.service'
import { BaseRepository } from '@core/database/repositories/base.repository'

import { ServiceAccount, ServiceSecret } from '../entities'

/**
 * Service accounts with their secrets. Always read from the database: a stopped account or a
 * removed secret must stop working at once, and hashes do not belong in the cache.
 */
@Injectable()
export class ServiceAccountRepository extends BaseRepository<ServiceAccount> {
  protected entityName = 'service_account'

  constructor(
    @InjectRepository(ServiceAccount) repository: Repository<ServiceAccount>,
    cacheService: CacheService
  ) {
    super(repository, cacheService)
  }

  list(): Promise<ServiceAccount[]> {
    return this.repository.find({
      relations: { secrets: true },
      order: { name: 'ASC', secrets: { createdAt: 'ASC' } }
    })
  }

  findByName(name: string): Promise<ServiceAccount | null> {
    return this.repository.findOne({
      where: { name },
      relations: { secrets: true },
      order: { secrets: { createdAt: 'ASC' } }
    })
  }

  /** Inside a transaction: nobody else changes the account or its secrets meanwhile */
  async lock(manager: EntityManager, name: string): Promise<ServiceAccount | null> {
    const account = await manager.findOne(ServiceAccount, {
      where: { name },
      lock: { mode: 'pessimistic_write' }
    })
    if (account) account.secrets = await manager.findBy(ServiceSecret, { accountId: account.id })
    return account
  }

  /** The hashes to compare a secret with; none for an unknown or stopped account */
  async activeSecrets(name: string): Promise<Pick<ServiceSecret, 'id' | 'hash'>[]> {
    return this.repository.manager
      .createQueryBuilder(ServiceSecret, 'secret')
      .innerJoin('secret.account', 'account')
      .select(['secret.id', 'secret.hash'])
      .where('account.name = :name AND account."isActive"', { name })
      .getMany()
  }

  /** At most one write a minute for each secret, however often it is used */
  async markUsed(secretId: string): Promise<void> {
    await this.repository.manager.query(
      `UPDATE service_secrets SET "lastUsedAt" = now()
        WHERE id = $1 AND ("lastUsedAt" IS NULL OR "lastUsedAt" < now() - interval '1 minute')`,
      [secretId]
    )
  }
}
