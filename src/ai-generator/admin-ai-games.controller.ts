import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { PaginatedResult } from '../common/pagination';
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
}
