import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { requestMeta } from '../common/utils/request-meta.util';
import { CreateContestDto } from './dto/create-contest.dto';
import { UpdateContestDto } from './dto/update-contest.dto';
import { MegaSenaContestsService } from './mega-sena-contests.service';
import {
  ContestCheckResult,
  ContestDeletionResult,
} from './mega-sena.types';

@ApiTags('admin/mega-sena')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/mega-sena/contests')
export class AdminMegaSenaContestsController {
  constructor(private readonly contests: MegaSenaContestsService) {}

  @Post()
  @ApiOperation({
    summary:
      'Cadastra o resultado de um concurso e confere os jogos das participacoes pagas',
  })
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateContestDto,
    @Req() request: Request,
  ): Promise<ContestCheckResult> {
    return this.contests.create(actor, dto, requestMeta(request));
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'Corrige o resultado de um concurso (exige reason) e reexecuta a conferencia',
  })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateContestDto,
    @Req() request: Request,
  ): Promise<ContestCheckResult> {
    return this.contests.update(actor, id, dto, requestMeta(request));
  }

  @Post(':id/recheck')
  @ApiOperation({
    summary: 'Reexecuta a conferencia dos jogos do concurso (idempotente)',
  })
  recheck(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ContestCheckResult> {
    return this.contests.recheck(actor, id, requestMeta(request));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Exclui um concurso de qualquer status e remove as conferencias vinculadas (somente ADMIN)',
  })
  remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ContestDeletionResult> {
    return this.contests.remove(actor, id, requestMeta(request));
  }
}
