import { ApiPropertyOptional } from '@nestjs/swagger';
import { GameOrigin, PaymentStatus } from '@prisma/client';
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

export const GAME_SORT_OPTIONS = [
  'createdAt:desc',
  'createdAt:asc',
] as const;

export type GameSortOption = (typeof GAME_SORT_OPTIONS)[number];

export class ListGamesQueryDto {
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

  @ApiPropertyOptional({ minimum: 0, maximum: 6 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  hits?: number;

  @ApiPropertyOptional({
    enum: PaymentStatus,
    description: 'A rota geral so retorna jogos PAID',
  })
  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;

  @ApiPropertyOptional({ description: 'Busca pelo nome do participante' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({
    enum: GAME_SORT_OPTIONS,
    default: 'createdAt:desc',
  })
  @IsOptional()
  @IsIn(GAME_SORT_OPTIONS)
  sort: GameSortOption = 'createdAt:desc';
}
