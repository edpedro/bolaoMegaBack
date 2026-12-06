import { ApiPropertyOptional } from '@nestjs/swagger';
import { GameOrigin } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const CONTEST_RESULT_SORT_OPTIONS = [
  'hits:desc',
  'hits:asc',
  'checkedAt:desc',
  'checkedAt:asc',
] as const;

export type ContestResultSortOption =
  (typeof CONTEST_RESULT_SORT_OPTIONS)[number];

export class ListContestResultsQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;

  @ApiPropertyOptional({ description: 'Filtra por participante' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  participantId?: string;

  @ApiPropertyOptional({ enum: GameOrigin })
  @IsOptional()
  @IsEnum(GameOrigin)
  origin?: GameOrigin;

  @ApiPropertyOptional({ minimum: 0, maximum: 6 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  hits?: number;

  @ApiPropertyOptional({
    enum: CONTEST_RESULT_SORT_OPTIONS,
    default: 'hits:desc',
  })
  @IsOptional()
  @IsIn(CONTEST_RESULT_SORT_OPTIONS)
  sort: ContestResultSortOption = 'hits:desc';
}
