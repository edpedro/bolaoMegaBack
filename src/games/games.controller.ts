import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PaginatedResult } from '../common/pagination';
import { requestMeta } from '../common/utils/request-meta.util';
import { ListGamesQueryDto } from './dto/list-games-query.dto';
import { ListMyGamesQueryDto } from './dto/list-my-games-query.dto';
import {
  DeletedGameView,
  GamesService,
  GameView,
} from './games.service';

@ApiTags('games')
@ApiBearerAuth()
@Controller('games')
export class GamesController {
  constructor(private readonly gamesService: GamesService) {}

  @Get('my-games')
  @ApiOperation({ summary: 'Lista os jogos do usuario autenticado' })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyGamesQueryDto,
  ): Promise<PaginatedResult<GameView>> {
    return this.gamesService.listMine(user.id, query);
  }

  @Get()
  @ApiOperation({
    summary: 'Lista jogos validos (participacoes PAID) de todos',
  })
  list(
    @Query() query: ListGamesQueryDto,
  ): Promise<PaginatedResult<GameView>> {
    return this.gamesService.listAll(query);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exclui logicamente um jogo manual ainda nao pago',
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<DeletedGameView> {
    return this.gamesService.remove(user, id, requestMeta(request));
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Detalha um jogo valido, do dono ou de um ADMIN',
  })
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<GameView> {
    return this.gamesService.findOne(user, id);
  }
}
