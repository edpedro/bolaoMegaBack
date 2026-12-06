import { Module } from '@nestjs/common';
import { StatisticsModule } from '../statistics/statistics.module';
import { AdminMegaSenaContestsController } from './admin-mega-sena-contests.controller';
import { AdminMegaSenaController } from './admin-mega-sena.controller';
import { MegaSenaContestsService } from './mega-sena-contests.service';
import { MegaSenaImportService } from './mega-sena-import.service';
import { MegaSenaResultsService } from './mega-sena-results.service';
import { MegaSenaController } from './mega-sena.controller';
import { MegaSenaFetcher } from './import/mega-sena.fetcher';

@Module({
  imports: [StatisticsModule],
  controllers: [
    MegaSenaController,
    AdminMegaSenaController,
    AdminMegaSenaContestsController,
  ],
  providers: [
    MegaSenaContestsService,
    MegaSenaResultsService,
    MegaSenaImportService,
    MegaSenaFetcher,
  ],
  exports: [MegaSenaContestsService, MegaSenaResultsService, MegaSenaImportService],
})
export class MegaSenaModule {}
