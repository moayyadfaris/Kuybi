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
  Query,
  UseGuards
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { GetUser, JwtAuthGuard } from '@core/auth'
import { AbilityGuard, Action, CheckAbility } from '@core/authorization'
import { Idempotent } from '@core/idempotency'
import { RequireLiveSession, ServiceUser } from '@core/service-auth'

import { Subject } from '../../../auth/permissions'
import { CreateNoteDto, ListNotesQueryDto, UpdateNoteDto } from '../dto/note.dto'
import { Note } from '../entities/note.entity'
import { NotesService } from '../services/notes.service'

/** The example feature: personal notes, for people signed in to Kuybi */
@ApiTags('notes')
@ApiBearerAuth()
@Controller('v1/notes')
@UseGuards(JwtAuthGuard, AbilityGuard)
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  @Post()
  @Idempotent()
  @CheckAbility({ action: Action.Create, subject: Subject.Note })
  @ApiOperation({ summary: 'Create a note' })
  create(@Body() dto: CreateNoteDto, @GetUser() user: ServiceUser): Promise<Note> {
    return this.notes.create(dto, user)
  }

  @Get()
  @CheckAbility({ action: Action.Read, subject: Subject.Note })
  @ApiOperation({ summary: 'List the notes you may read, newest first' })
  list(@Query() query: ListNotesQueryDto, @GetUser() user: ServiceUser): Promise<Note[]> {
    return this.notes.list(query, user)
  }

  @Get(':id')
  @CheckAbility({ action: Action.Read, subject: Subject.Note })
  @ApiOperation({ summary: 'Get a note' })
  get(@Param('id', ParseUUIDPipe) id: string, @GetUser() user: ServiceUser): Promise<Note> {
    return this.notes.get(id, user)
  }

  @Patch(':id')
  @CheckAbility({ action: Action.Update, subject: Subject.Note })
  @ApiOperation({ summary: 'Change a note' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNoteDto,
    @GetUser() user: ServiceUser
  ): Promise<Note> {
    return this.notes.update(id, dto, user)
  }

  // It cannot be undone, so Kuybi is asked whether the session is still valid
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequireLiveSession()
  @CheckAbility({ action: Action.Delete, subject: Subject.Note })
  @ApiOperation({ summary: 'Delete a note' })
  remove(@Param('id', ParseUUIDPipe) id: string, @GetUser() user: ServiceUser): Promise<void> {
    return this.notes.remove(id, user)
  }
}
