import { Module } from '@nestjs/common';
import { AdminBolaoSettingsController } from './bolao-settings.controller';
import { BolaoSettingsService } from './bolao-settings.service';

@Module({
  controllers: [AdminBolaoSettingsController],
  providers: [BolaoSettingsService],
  exports: [BolaoSettingsService],
})
export class SettingsModule {}
