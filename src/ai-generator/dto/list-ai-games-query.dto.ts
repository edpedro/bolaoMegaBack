import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const AI_GAME_SORT_OPTIONS = [
  'createdAt:desc',
  'createdAt:asc',
] as const;

export type AiGameSortOption = (typeof AI_GAME_SORT_OPTIONS)[number];

export class ListAiGamesQueryDto {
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

  @ApiPropertyOptional({ description: 'Busca pelo nome do participante' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  contestNumber?: number;

  @ApiPropertyOptional({
    enum: AI_GAME_SORT_OPTIONS,
    default: 'createdAt:desc',
  })
  @IsOptional()
  @IsIn(AI_GAME_SORT_OPTIONS)
  sort: AiGameSortOption = 'createdAt:desc';
}
