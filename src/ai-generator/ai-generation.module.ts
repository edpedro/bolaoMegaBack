import { Module } from '@nestjs/common';
import { StatisticsModule } from '../statistics/statistics.module';
import { AdminAiGamesController } from './admin-ai-games.controller';
import { AdminAiGenerationController } from './admin-ai-generation.controller';
import { AiGenerationService } from './ai-generation.service';
import { COMBINATION_GENERATOR } from './ai-generator.constants';
import { MegaSenaAiService } from './mega-sena-ai.service';

@Module({
  imports: [StatisticsModule],
  controllers: [AdminAiGenerationController, AdminAiGamesController],
  providers: [
    AiGenerationService,
    MegaSenaAiService,
    {
      provide: COMBINATION_GENERATOR,
      useExisting: MegaSenaAiService,
    },
  ],
  exports: [AiGenerationService],
})
export class AiGenerationModule {}
