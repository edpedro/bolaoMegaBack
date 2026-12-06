import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { StatisticsQueryDto } from './dto/statistics-query.dto';
import { StatisticsResult } from './statistics.calculator';
import { StatisticsService } from './statistics.service';

@ApiTags('statistics')
@ApiBearerAuth()
@Controller('statistics')
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  @Get()
  @ApiOperation({
    summary: 'Retorna estatisticas dos numeros da Mega-Sena por janela',
  })
  get(@Query() query: StatisticsQueryDto): Promise<StatisticsResult> {
    return this.statisticsService.getStatistics(query.window);
  }
}
