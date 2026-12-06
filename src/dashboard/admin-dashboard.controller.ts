import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AdminDashboardView,
  DashboardService,
} from './dashboard.service';
import { AdminDashboardQueryDto } from './dto/admin-dashboard-query.dto';

@ApiTags('admin/dashboard')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @ApiOperation({
    summary:
      'Indicadores gerais, arrecadacao e series para graficos (somente ADMIN)',
  })
  get(
    @Query() query: AdminDashboardQueryDto,
  ): Promise<AdminDashboardView> {
    return this.dashboard.getAdminDashboard(query);
  }
}
