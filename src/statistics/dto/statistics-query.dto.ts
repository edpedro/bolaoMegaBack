import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export const STATISTICS_WINDOW_OPTIONS = ['all', '20', '50', '100'] as const;

export type StatisticsWindowOption =
  (typeof STATISTICS_WINDOW_OPTIONS)[number];

export class StatisticsQueryDto {
  @ApiPropertyOptional({
    enum: STATISTICS_WINDOW_OPTIONS,
    default: 'all',
    description: 'Historico completo ou ultimos N concursos',
  })
  @IsOptional()
  @IsIn(STATISTICS_WINDOW_OPTIONS)
  window: StatisticsWindowOption = 'all';
}
