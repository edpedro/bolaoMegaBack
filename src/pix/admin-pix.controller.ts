import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import { UpdatePixSettingsDto } from './dto/update-pix-settings.dto';
import { PixService, PixSettingsView } from './pix.service';

@ApiTags('admin/pix')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/pix-settings')
export class AdminPixController {
  constructor(private readonly pixService: PixService) {}

  @Get()
  @ApiOperation({ summary: 'Retorna a configuracao de PIX (somente ADMIN)' })
  get(): Promise<PixSettingsView> {
    return this.pixService.getSettings();
  }

  @Put()
  @ApiOperation({
    summary:
      'Cadastra ou atualiza a configuracao de PIX e gera o QR Code (somente ADMIN)',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdatePixSettingsDto,
    @Req() request: Request,
  ): Promise<PixSettingsView> {
    return this.pixService.update(actor, dto, requestMeta(request));
  }
}
