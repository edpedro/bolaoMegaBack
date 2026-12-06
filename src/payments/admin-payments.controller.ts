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
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PaginatedResult } from '../common/pagination';
import { requestMeta } from '../common/utils/request-meta.util';
import { ConfirmPaymentDto } from './dto/confirm-payment.dto';
import { ListAdminPaymentsQueryDto } from './dto/list-admin-payments-query.dto';
import {
  AdminPaymentListItem,
  ConfirmPaymentResult,
  PaymentsService,
} from './payments.service';

@ApiTags('admin/payments')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista pagamentos com filtros de status, busca e periodo',
  })
  list(
    @Query() query: ListAdminPaymentsQueryDto,
  ): Promise<PaginatedResult<AdminPaymentListItem>> {
    return this.paymentsService.listAdmin(query);
  }

  @Post(':participationId/confirm')
  @ApiOperation({
    summary:
      'Confirma manualmente o pagamento e dispara a geracao automatica (idempotente)',
  })
  confirm(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('participationId') participationId: string,
    @Body() dto: ConfirmPaymentDto,
    @Req() request: Request,
  ): Promise<ConfirmPaymentResult> {
    return this.paymentsService.confirm(
      actor,
      participationId,
      dto,
      requestMeta(request),
    );
  }
}
