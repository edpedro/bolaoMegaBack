import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PaginatedResult } from '../common/pagination';
import { requestMeta } from '../common/utils/request-meta.util';
import {
  AdminAiGameView,
  AiGenerationService,
} from './ai-generation.service';
import { ListAiGamesQueryDto } from './dto/list-ai-games-query.dto';

@ApiTags('admin/ai')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/ai')
export class AdminAiGamesController {
  constructor(private readonly aiGeneration: AiGenerationService) {}

  @Get('games')
  @ApiOperation({
    summary: 'Lista os jogos gerados pela IA com participante e concurso',
  })
  list(
    @Query() query: ListAiGamesQueryDto,
  ): Promise<PaginatedResult<AdminAiGameView>> {
    return this.aiGeneration.listAiGames(query);
  }

  @Get('games/export')
  @ApiOperation({
    summary:
      'Exporta planilha Excel com todos os jogos (manuais e IA), nomes, CPFs e status (somente ADMIN)',
  })
  async export(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListAiGamesQueryDto,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.aiGeneration.exportGames(
      actor,
      query,
      requestMeta(request),
    );

    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    response.setHeader('Content-Length', buffer.length.toString());
    response.end(buffer);
  }
}
