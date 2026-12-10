import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PaginatedResult } from '../common/pagination';
import { requestMeta } from '../common/utils/request-meta.util';
import { CreateParticipationDto } from './dto/create-participation.dto';
import { ListParticipationsQueryDto } from './dto/list-participations-query.dto';
import {
  CreatedParticipationView,
  ParticipationDetailView,
  ParticipationsService,
  ParticipationView,
} from './participations.service';

@ApiTags('participations')
@ApiBearerAuth()
@Controller('participations')
export class ParticipationsController {
  constructor(
    private readonly participationsService: ParticipationsService,
  ) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Cria participacao e jogo manual em uma unica transacao',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateParticipationDto,
    @Req() request: Request,
  ): Promise<CreatedParticipationView> {
    return this.participationsService.create(
      user,
      dto,
      requestMeta(request),
    );
  }

  @Post('restore-manual-game')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Adiciona o jogo manual a participacao que ja possui o jogo da IA, sem novo pagamento',
  })
  restoreManualGame(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateParticipationDto,
    @Req() request: Request,
  ): Promise<ParticipationDetailView> {
    return this.participationsService.restoreManualGame(
      user,
      dto,
      requestMeta(request),
    );
  }

  @Get('my')
  @ApiOperation({ summary: 'Lista as participacoes do usuario autenticado' })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListParticipationsQueryDto,
  ): Promise<PaginatedResult<ParticipationView>> {
    return this.participationsService.listMine(user.id, query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Detalha uma participacao do dono ou de um ADMIN',
  })
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ParticipationDetailView> {
    return this.participationsService.findOne(user, id);
  }
}
