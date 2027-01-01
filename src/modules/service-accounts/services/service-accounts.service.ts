import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { randomBytes } from 'crypto'
import { EntityManager } from 'typeorm'

import { hashTokenSecret } from '@core/security'

import {
  CreateServiceAccountDto,
  NewServiceAccountDto,
  NewServiceSecretDto,
  ServiceAccountDto,
  ServiceSecretDto,
  UpdateServiceAccountDto
} from '../dto/service-account.dto'
import { ServiceAccount, ServiceSecret } from '../entities'
import { ServiceAccountRepository } from '../repositories/service-account.repository'

/** One in use, and one that is replacing it */
const MAX_SECRETS = 2

/** The prefix lets secret scanners and people recognize it */
const newSecret = () => `kuybi_svc_${randomBytes(32).toString('base64url')}`

/** Service accounts and their secrets, managed by people (ServiceAccountsController) */
@Injectable()
export class ServiceAccountsService {
  constructor(private readonly accounts: ServiceAccountRepository) {}

  async list(): Promise<ServiceAccountDto[]> {
    return (await this.accounts.list()).map(ServiceAccountDto.from)
  }

  async create({ name, description }: CreateServiceAccountDto): Promise<NewServiceAccountDto> {
    return this.accounts.transaction(async manager => {
      // Without an exception on a duplicate, which two requests at once could cause
      const { raw } = await manager
        .createQueryBuilder()
        .insert()
        .into(ServiceAccount)
        .values({ name, description: description ?? null })
        .orIgnore()
        .returning('id')
        .execute()
      if (!raw.length)
        throw new ConflictException(`The name "${name}" is or was used by another service`)

      const account = await manager.findOneByOrFail(ServiceAccount, { name })
      const { secret, ...row } = await this.insertSecret(manager, account.id)
      return { ...ServiceAccountDto.from({ ...account, secrets: [] }), secrets: [row], secret }
    })
  }

  async update(name: string, changes: UpdateServiceAccountDto): Promise<ServiceAccountDto> {
    const account = await this.accounts.transaction(async manager => {
      const found = await this.lock(manager, name)
      const isActive = changes.isActive ?? found.isActive
      const { description = found.description } = changes
      await manager.update(ServiceAccount, found.id, { isActive, description })
      return { ...found, isActive, description }
    })
    return ServiceAccountDto.from(account)
  }

  /** Its secrets go; its name stays taken */
  async remove(name: string): Promise<void> {
    await this.accounts.transaction(async manager => {
      const account = await this.lock(manager, name)
      await manager.delete(ServiceSecret, { accountId: account.id })
      await manager.softDelete(ServiceAccount, account.id)
    })
  }

  async addSecret(name: string): Promise<NewServiceSecretDto> {
    return this.accounts.transaction(async manager => {
      const account = await this.lock(manager, name)
      if (account.secrets.length >= MAX_SECRETS) {
        throw new ConflictException(
          `"${name}" has ${MAX_SECRETS} secrets already: remove the one that is no longer used`
        )
      }
      return this.insertSecret(manager, account.id)
    })
  }

  async removeSecret(name: string, id: string): Promise<void> {
    await this.accounts.transaction(async manager => {
      const account = await this.lock(manager, name)
      const { affected } = await manager.delete(ServiceSecret, { id, accountId: account.id })
      if (!affected) throw new NotFoundException(`"${name}" has no secret ${id}`)
    })
  }

  private async lock(manager: EntityManager, name: string): Promise<ServiceAccount> {
    const account = await this.accounts.lock(manager, name)
    if (!account) throw new NotFoundException(`There is no service named "${name}"`)
    return account
  }

  private async insertSecret(
    manager: EntityManager,
    accountId: string
  ): Promise<NewServiceSecretDto> {
    const secret = newSecret()
    const row = await manager.save(
      manager.create(ServiceSecret, { accountId, hash: hashTokenSecret(secret) })
    )
    return { ...ServiceSecretDto.from({ ...row, lastUsedAt: null }), secret }
  }
}
