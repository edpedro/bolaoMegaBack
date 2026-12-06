import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaymentSettingsView, PaymentsService } from './payments.service';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('settings')
  @ApiOperation({
    summary: 'Retorna a configuracao de PIX e o valor vigente',
  })
  settings(): Promise<PaymentSettingsView> {
    return this.paymentsService.getSettings();
  }
}
