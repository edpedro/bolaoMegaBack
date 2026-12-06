import { Module } from '@nestjs/common';
import { AdminPixController } from './admin-pix.controller';
import { PixQrCodeGenerator } from './pix-qrcode.generator';
import { PixPayloadGenerator } from './pix-payload-generator';
import { PixService } from './pix.service';

@Module({
  controllers: [AdminPixController],
  providers: [PixService, PixQrCodeGenerator, PixPayloadGenerator],
  exports: [PixService],
})
export class PixModule {}
