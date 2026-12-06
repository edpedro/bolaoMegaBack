import { Module } from '@nestjs/common';
import { AiGenerationModule } from '../ai-generator/ai-generation.module';
import { AdminPaymentsController } from './admin-payments.controller';
import { ParticipationPaymentsController } from './participation-payments.controller';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [AiGenerationModule],
  controllers: [
    PaymentsController,
    ParticipationPaymentsController,
    AdminPaymentsController,
  ],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
