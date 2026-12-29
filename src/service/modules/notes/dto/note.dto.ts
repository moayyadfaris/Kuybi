import { PartialType } from '@nestjs/swagger'
import { PaginationQueryDto } from '@shared/dto'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'

export class CreateNoteDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string

  @IsString()
  @MaxLength(20_000)
  body: string
}

// A property may be left out, but not null
export class UpdateNoteDto extends PartialType(CreateNoteDto, { skipNullProperties: false }) {}

export class ListNotesQueryDto extends PaginationQueryDto {}
