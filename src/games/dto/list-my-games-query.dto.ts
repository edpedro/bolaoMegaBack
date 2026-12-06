import { ApiPropertyOptional } from '@nestjs/swagger';
import { GameOrigin } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { GAME_SORT_OPTIONS, GameSortOption } from './list-games-query.dto';

export class ListMyGamesQueryDto {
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

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  contestNumber?: number;

  @ApiPropertyOptional({ enum: GameOrigin })
  @IsOptional()
  @IsEnum(GameOrigin)
  origin?: GameOrigin;

  @ApiPropertyOptional({
    enum: GAME_SORT_OPTIONS,
    default: 'createdAt:desc',
  })
  @IsOptional()
  @IsIn(GAME_SORT_OPTIONS)
  sort: GameSortOption = 'createdAt:desc';
}
