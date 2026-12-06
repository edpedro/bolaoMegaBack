import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { PaginatedResult } from '../common/pagination';
import { AuditLogView, AuditService } from './audit.service';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

@ApiTags('admin/audit')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/audit-logs')
export class AdminAuditLogsController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista registros de auditoria com filtros e paginacao',
  })
  list(
    @Query() query: ListAuditLogsQueryDto,
  ): Promise<PaginatedResult<AuditLogView>> {
    return this.audit.list(query);
  }
}
