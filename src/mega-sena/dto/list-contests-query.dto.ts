import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ContestStatus } from '@prisma/client';

export class ListContestsQueryDto {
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

  @ApiPropertyOptional({
    default: false,
    description:
      'Quando true, retorna apenas o concurso mais recente (ignora page/pageSize)',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }
    return value === true || value === 'true' || value === '1';
  })
  @IsBoolean()
  latestOnly?: boolean;

  @ApiPropertyOptional({
    enum: ['ABERTO', 'FINALIZADO', 'CANCELADO'],
    description: 'Filtra por status do concurso',
  })
  @IsOptional()
  @IsEnum(ContestStatus)
  status?: ContestStatus;
}
