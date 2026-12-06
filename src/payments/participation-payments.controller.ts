import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import {
  ParticipationPaymentView,
  PaymentsService,
} from './payments.service';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('participations')
export class ParticipationPaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get(':id/payment')
  @ApiOperation({
    summary: 'Consulta o pagamento e o PIX de uma participacao do dono',
  })
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ParticipationPaymentView> {
    return this.paymentsService.getParticipationPayment(user, id);
  }
}
