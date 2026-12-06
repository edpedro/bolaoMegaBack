import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import {
  DashboardService,
  MyDashboardView,
} from './dashboard.service';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('me')
  @ApiOperation({
    summary: 'Indicadores do participante autenticado e ultimo concurso',
  })
  me(@CurrentUser() user: AuthenticatedUser): Promise<MyDashboardView> {
    return this.dashboard.getMyDashboard(user.id);
  }
}
