import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import {
  PaginatedResult,
} from '../common/pagination';
import {
  PublicParticipant,
  UsersService,
} from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista participantes com dados publicos (sem CPF)',
  })
  list(
    @Query() query: ListUsersQueryDto,
  ): Promise<PaginatedResult<PublicParticipant>> {
    return this.usersService.listPublic(query);
  }

  @Get('me')
  @ApiOperation({ summary: 'Retorna o perfil publico do usuario autenticado' })
  me(@CurrentUser() user: AuthenticatedUser): Promise<PublicParticipant> {
    return this.usersService.getMe(user.id);
  }
}
