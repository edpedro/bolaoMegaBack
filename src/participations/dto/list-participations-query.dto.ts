import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

export const PARTICIPATION_SORT_OPTIONS = [
  'createdAt:desc',
  'createdAt:asc',
] as const;

export type ParticipationSortOption =
  (typeof PARTICIPATION_SORT_OPTIONS)[number];

export class ListParticipationsQueryDto {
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

  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  contestNumber?: number;

  @ApiPropertyOptional({
    enum: PARTICIPATION_SORT_OPTIONS,
    default: 'createdAt:desc',
  })
  @IsOptional()
  @IsIn(PARTICIPATION_SORT_OPTIONS)
  sort: ParticipationSortOption = 'createdAt:desc';
}
