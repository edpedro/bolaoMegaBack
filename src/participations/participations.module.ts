import { Module } from '@nestjs/common';
import { AiGenerationModule } from '../ai-generator/ai-generation.module';
import { AdminParticipationsController } from './admin-participations.controller';
import { ParticipationsController } from './participations.controller';
import { ParticipationsService } from './participations.service';

@Module({
  imports: [AiGenerationModule],
  controllers: [ParticipationsController, AdminParticipationsController],
  providers: [ParticipationsService],
  exports: [ParticipationsService],
})
export class ParticipationsModule {}
