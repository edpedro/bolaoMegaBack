import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import {
  BolaoSettingsService,
  BolaoSettingsView,
} from './bolao-settings.service';
import { UpdateBolaoSettingsDto } from './dto/update-bolao-settings.dto';

@ApiTags('admin/settings')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/bolao-settings')
export class AdminBolaoSettingsController {
  constructor(private readonly bolaoSettingsService: BolaoSettingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Retorna o concurso alvo atual das novas participacoes',
  })
  get(): Promise<BolaoSettingsView> {
    return this.bolaoSettingsService.getSettings();
  }

  @Put()
  @ApiOperation({
    summary: 'Define o concurso alvo das novas participacoes (somente ADMIN)',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdateBolaoSettingsDto,
    @Req() request: Request,
  ): Promise<BolaoSettingsView> {
    return this.bolaoSettingsService.update(actor, dto, requestMeta(request));
  }
}
