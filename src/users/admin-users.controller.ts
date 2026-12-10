import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PaginatedResult } from '../common/pagination';
import { requestMeta } from '../common/utils/request-meta.util';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { UpdateUserStatusDto } from './dto/update-user-status.dto';
import {
  AdminUserDetail,
  AdminUserSummary,
  ReleaseManualGameView,
  UsersService,
} from './users.service';

@ApiTags('admin/users')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista usuarios com CPF mascarado (somente ADMIN)',
  })
  list(
    @Query() query: ListUsersQueryDto,
  ): Promise<PaginatedResult<AdminUserSummary>> {
    return this.usersService.listAdmin(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Detalha um usuario, suas participacoes e jogos (somente ADMIN)',
  })
  detail(@Param('id') id: string): Promise<AdminUserDetail> {
    return this.usersService.getAdminDetail(id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Ativa ou desativa um usuario (somente ADMIN)' })
  updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() request: Request,
  ): Promise<AdminUserSummary> {
    return this.usersService.updateStatus(
      actor,
      id,
      dto.isActive,
      requestMeta(request),
    );
  }

  @Patch(':id/role')
  @ApiOperation({ summary: 'Altera o perfil de um usuario (somente ADMIN)' })
  updateRole(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateUserRoleDto,
    @Req() request: Request,
  ): Promise<AdminUserSummary> {
    return this.usersService.updateRole(
      actor,
      id,
      dto.role,
      requestMeta(request),
    );
  }

  @Post(':id/release-manual-game')
  @ApiOperation({
    summary:
      'Libera um novo jogo manual para o usuario, mantendo o jogo da IA intacto (somente ADMIN)',
  })
  releaseManualGame(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ReleaseManualGameView> {
    return this.usersService.releaseManualGame(
      actor,
      id,
      requestMeta(request),
    );
  }
}
