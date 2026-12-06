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
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ContestStatus } from '@prisma/client';

export class UpdateContestDto {
  @ApiPropertyOptional({ example: '2026-12-05T00:00:00.000Z' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  drawDate?: Date;

  @ApiPropertyOptional({
    example: [5, 14, 25, 31, 45, 59],
    type: [Number],
    minItems: 6,
    maxItems: 6,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(6)
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(60, { each: true })
  numbers?: number[];

  @ApiPropertyOptional({
    example: 15000000,
    description: 'Valor estimado do prêmio em centavos',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  prizeEstimated?: number;

  @ApiPropertyOptional({
    example: 'FINALIZADO',
    enum: ['ABERTO', 'FINALIZADO', 'CANCELADO'],
  })
  @IsOptional()
  @IsEnum(ContestStatus)
  status?: ContestStatus;

  @ApiProperty({
    example: 'Correcao do resultado publicado pela Caixa',
    minLength: 3,
    maxLength: 500,
  })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
