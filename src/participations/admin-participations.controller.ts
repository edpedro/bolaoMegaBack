import { Controller, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import {
  CancelParticipationView,
  ParticipationsService,
} from './participations.service';

@ApiTags('admin/participations')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/participations')
export class AdminParticipationsController {
  constructor(
    private readonly participationsService: ParticipationsService,
  ) {}

  @Post(':id/cancel')
  @ApiOperation({
    summary:
      'Cancela uma participacao com pagamento pendente (idempotente)',
  })
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<CancelParticipationView> {
    return this.participationsService.cancel(actor, id, requestMeta(request));
  }
}
