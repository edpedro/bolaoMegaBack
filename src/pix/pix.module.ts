import { Module } from '@nestjs/common';
import { AdminPixController } from './admin-pix.controller';
import { PixQrCodeGenerator } from './pix-qrcode.generator';
import { PixService } from './pix.service';

@Module({
  controllers: [AdminPixController],
  providers: [PixService, PixQrCodeGenerator],
  exports: [PixService],
})
export class PixModule {}
