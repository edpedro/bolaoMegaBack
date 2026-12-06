import { Controller, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import {
  AiGenerationOutcome,
  AiGenerationService,
} from './ai-generation.service';

@ApiTags('admin/ai')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/participations')
export class AdminAiGenerationController {
  constructor(private readonly aiGeneration: AiGenerationService) {}

  @Post(':id/regenerate-ai')
  @ApiOperation({
    summary:
      'Reprocessa a geracao do jogo AI quando a tentativa anterior falhou (somente ADMIN)',
  })
  regenerate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<AiGenerationOutcome> {
    return this.aiGeneration.regenerate(actor, id, requestMeta(request));
  }
}
