import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength
} from 'class-validator'

import { StoryPriority, StoryStatus, StoryType } from '../entities/story.entity'

export class CreateStoryDto {
  @ApiProperty({
    description: 'Story title',
    minLength: 3,
    maxLength: 200,
    example: 'Breaking News: Major Event'
  })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string

  @ApiPropertyOptional({
    description:
      'Story text, plain or HTML. Unsafe HTML (scripts, event handlers, styles) is removed.',
    minLength: 10,
    maxLength: 10000,
    example: 'Detailed story content...'
  })
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(10000)
  details?: string | null

  @ApiProperty({
    description: 'Story type',
    enum: StoryType,
    default: StoryType.STORY,
    example: StoryType.STORY
  })
  @IsEnum(StoryType)
  type: StoryType

  @ApiProperty({
    description: 'Story status',
    enum: StoryStatus,
    default: StoryStatus.DRAFT,
    example: StoryStatus.DRAFT
  })
  @IsOptional()
  @IsEnum(StoryStatus)
  status?: StoryStatus

  @ApiPropertyOptional({
    description: 'Story start time',
    example: '2024-01-15T10:00:00Z'
  })
  @IsOptional()
  @IsDateString()
  fromTime?: string | null

  @ApiPropertyOptional({
    description: 'Story end time',
    example: '2024-01-15T18:00:00Z'
  })
  @IsOptional()
  @IsDateString()
  toTime?: string | null

  @ApiProperty({
    description: 'Story priority',
    enum: StoryPriority,
    default: StoryPriority.NORMAL,
    example: StoryPriority.NORMAL
  })
  @IsEnum(StoryPriority)
  priority: StoryPriority

  @ApiPropertyOptional({
    description: 'Parent story ID (for threaded stories)',
    example: 123
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  parentId?: number

  @ApiPropertyOptional({
    description: 'Additional metadata',
    example: { source: 'mobile', verified: true }
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>

  @ApiPropertyOptional({
    description: 'Staff notes, shown only to those who can edit the story',
    maxLength: 10000,
    example: 'Needs fact-checking'
  })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  internalNotes?: string | null

  @ApiPropertyOptional({
    description: 'Latitude coordinate',
    minimum: -90,
    maximum: 90,
    example: 40.7128
  })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null

  @ApiPropertyOptional({
    description: 'Longitude coordinate',
    minimum: -180,
    maximum: 180,
    example: -74.006
  })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null

  @ApiPropertyOptional({
    description: 'Full address',
    maxLength: 255,
    example: '123 Main St, New York'
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string | null

  @ApiPropertyOptional({
    description: 'City name',
    maxLength: 100,
    example: 'New York'
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string | null

  @ApiPropertyOptional({
    description: 'Region/State name',
    maxLength: 100,
    example: 'New York'
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  region?: string | null

  @ApiPropertyOptional({
    description: 'Country ID',
    example: 1
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  countryId?: number | null

  @ApiPropertyOptional({
    description: 'Array of category IDs to assign to the story',
    type: [String],
    example: ['550e8400-e29b-41d4-a716-446655440000'],
    maxItems: 20
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  categoryIds?: string[]

  @ApiPropertyOptional({
    description: 'Array of tag IDs to assign to the story',
    type: [Number],
    example: [1, 2, 3],
    maxItems: 50
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsInt({ each: true })
  tagIds?: number[]

  @ApiPropertyOptional({
    description: "Array of tag names to assign to the story (will create tags if they don't exist)",
    type: [String],
    example: ['sports', 'economy', 'breaking-news'],
    maxItems: 50
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MinLength(2, { each: true })
  @MaxLength(50, { each: true })
  tags?: string[]
}
