import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards
} from '@nestjs/common'
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags
} from '@nestjs/swagger'
import { Request } from 'express'

import { AbilityGuard, AclPrincipal, Action, CheckAbility, Subject } from '@modules/acl'
import { AuditService } from '@modules/audit'
import { AuditAction, AuditSeverity } from '@modules/audit/entities'

import { JwtAuthGuard } from '@core/auth'

import {
  CreateServiceAccountDto,
  NewServiceAccountDto,
  NewServiceSecretDto,
  ServiceAccountDto,
  UpdateServiceAccountDto
} from '../dto/service-account.dto'
import { ServiceAccountsService } from '../services/service-accounts.service'

/**
 * Services that may call other services. Only the super-admin has this permission by default:
 * a service acts without a person.
 */
@ApiTags('Service accounts')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'Needs the permission to manage ServiceAccount' })
@Controller('v1/service-accounts')
@UseGuards(JwtAuthGuard, AbilityGuard)
@CheckAbility({ action: Action.Manage, subject: Subject.ServiceAccount })
export class ServiceAccountsController {
  constructor(
    private readonly accounts: ServiceAccountsService,
    private readonly audit: AuditService
  ) {}

  @Get()
  @ApiOperation({ summary: 'List services, and when their secrets were last used' })
  @ApiOkResponse({ type: [ServiceAccountDto] })
  list() {
    return this.accounts.list()
  }

  @Post()
  @ApiOperation({ summary: 'Add a service', description: 'The answer shows its secret once.' })
  @ApiCreatedResponse({ type: NewServiceAccountDto })
  @ApiConflictResponse({ description: 'The name is taken, perhaps by a deleted service' })
  async create(@Body() body: CreateServiceAccountDto, @Req() req: Request) {
    const created = await this.accounts.create(body)
    await this.record(req, body.name, AuditAction.CREATE, 'service added', {
      description: body.description,
      credentialId: created.secrets[0].id
    })
    return created
  }

  @Patch(':name')
  @ApiOperation({ summary: 'Stop a service, start it again, or describe it' })
  @ApiOkResponse({ type: ServiceAccountDto })
  @ApiNotFoundResponse({ description: 'No such service' })
  async update(
    @Param('name') name: string,
    @Body() body: UpdateServiceAccountDto,
    @Req() req: Request
  ) {
    const updated = await this.accounts.update(name, body)
    await this.record(req, name, AuditAction.UPDATE, 'service changed', { ...body })
    return updated
  }

  @Delete(':name')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a service and its secrets',
    description: 'Its name can never be used again. To stop it for a while, set isActive to false.'
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such service' })
  async remove(@Param('name') name: string, @Req() req: Request) {
    await this.accounts.remove(name)
    await this.record(req, name, AuditAction.DELETE, 'service deleted', {})
  }

  @Post(':name/secrets')
  @ApiOperation({
    summary: 'Add a second secret, to replace the first',
    description: 'The answer shows it once. The first keeps working until it is removed.'
  })
  @ApiCreatedResponse({ type: NewServiceSecretDto })
  @ApiNotFoundResponse({ description: 'No such service' })
  @ApiConflictResponse({ description: 'It has two secrets already' })
  async addSecret(@Param('name') name: string, @Req() req: Request) {
    const created = await this.accounts.addSecret(name)
    await this.record(req, name, AuditAction.UPDATE, 'secret added', { credentialId: created.id })
    return created
  }

  @Delete(':name/secrets/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Remove a secret',
    description: 'No more tokens for it; those that exist end within 10 minutes.'
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such service or secret' })
  async removeSecret(
    @Param('name') name: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request
  ) {
    await this.accounts.removeSecret(name, id)
    await this.record(req, name, AuditAction.UPDATE, 'secret removed', { credentialId: id })
  }

  private async record(
    req: Request,
    name: string,
    action: AuditAction,
    what: string,
    newValues: Record<string, unknown>
  ) {
    const { id, email } = req.user as AclPrincipal
    await this.audit.logAction(this.audit.createContextFromRequest(req, { id, email }), {
      action,
      entityType: 'ServiceAccount',
      entityId: name,
      newValues,
      severity: AuditSeverity.CRITICAL,
      description: `${name}: ${what}`
    })
  }
}
