import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AdminStatisticsResult,
  StatisticsService,
} from './statistics.service';

@ApiTags('admin/statistics')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/statistics')
export class AdminStatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Retorna estatisticas comparativas por janela e dados para graficos (somente ADMIN)',
  })
  get(): Promise<AdminStatisticsResult> {
    return this.statisticsService.getAdminStatistics();
  }
}
