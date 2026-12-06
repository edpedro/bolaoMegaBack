import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { ContestStatus } from '@prisma/client';

export class CreateContestDto {
  @ApiProperty({ example: 2950, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  contestNumber!: number;

  @ApiProperty({ example: '2026-12-05T00:00:00.000Z' })
  @Type(() => Date)
  @IsDate()
  drawDate!: Date;

  @ApiProperty({
    example: [5, 14, 25, 31, 45, 59],
    type: [Number],
    minItems: 6,
    maxItems: 6,
  })
  @IsArray()
  @ArrayMinSize(6)
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(60, { each: true })
  numbers!: number[];

  @ApiPropertyOptional({
    example: 10000000,
    description: 'Valor estimado do prêmio em centavos',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  prizeEstimated?: number;

  @ApiPropertyOptional({
    example: 'ABERTO',
    enum: ['ABERTO', 'FINALIZADO', 'CANCELADO'],
    default: 'ABERTO',
  })
  @IsOptional()
  @IsEnum(ContestStatus)
  status?: ContestStatus;
}
