import { Injectable } from '@nestjs/common';
import * as QRCode from 'qrcode';

@Injectable()
export class PixQrCodeGenerator {
  async generate(payload: string): Promise<string> {
    return QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 1024,
      type: 'image/png',
    });
  }
}
