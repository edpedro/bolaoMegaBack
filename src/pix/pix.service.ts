import {
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { UpdatePixSettingsDto } from './dto/update-pix-settings.dto';
import { isTelefonePixValido, normalizarChavePix } from './pix-key.util';
import { PixQrCodeGenerator } from './pix-qrcode.generator';
import { PixPayloadGenerator } from './pix-payload-generator';

export interface PixSettingsView {
  amountCents: number;
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  qrCodeImage: string | null;
  pixCopyPaste: string;
  updatedAt: Date;
  updatedById: string | null;
}

@Injectable()
export class PixService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly qrCodeGenerator: PixQrCodeGenerator,
    private readonly pixPayloadGenerator: PixPayloadGenerator,
  ) {}

  async getSettings(): Promise<PixSettingsView> {
    const settings = await this.prisma.paymentSettings.findUnique({
      where: { id: 'singleton' },
    });

    if (!settings) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_SETTINGS_NOT_CONFIGURED',
        message: 'A configuracao de PIX ainda nao foi cadastrada',
      });
    }

    return this.toView(settings);
  }

  async update(
    actor: AuthenticatedUser,
    dto: UpdatePixSettingsDto,
    meta: RequestMeta,
  ): Promise<PixSettingsView> {
    const pixKey = normalizarChavePix(dto.pixKey);
    if (pixKey.startsWith('+55') && !isTelefonePixValido(pixKey)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_PIX_KEY',
        message:
          'Chave PIX deve ser um celular no formato +55DDNNNNNNNNN',
      });
    }

    const pixCopyPaste = this.pixPayloadGenerator.gerar({
      chave: pixKey,
      nome: dto.receiverName.trim(),
      cidade: dto.receiverCity.trim(),
      valorCents: dto.amountCents,
    });

    const qrCodeImage = await this.resolveQrCodeImage(dto, pixCopyPaste);

    const settings = await this.prisma.paymentSettings.upsert({
      where: { id: 'singleton' },
      update: {
        pixKey,
        receiverName: dto.receiverName.trim(),
        receiverCity: dto.receiverCity.trim(),
        pixCopyPaste,
        qrCodeImage,
        amountCents: dto.amountCents,
        updatedById: actor.id,
      },
      create: {
        id: 'singleton',
        pixKey,
        receiverName: dto.receiverName.trim(),
        receiverCity: dto.receiverCity.trim(),
        pixCopyPaste,
        qrCodeImage,
        amountCents: dto.amountCents,
        updatedById: actor.id,
      },
    });

    await this.audit.log({
      userId: actor.id,
      action: 'PIX_SETTINGS_UPDATED',
      entity: 'PaymentSettings',
      entityId: settings.id,
      metadata: {
        pixKey: settings.pixKey,
        amountCents: settings.amountCents,
        qrCodeGenerated: !dto.qrCodeImage?.trim(),
      },
      ...meta,
    });

    return this.toView(settings);
  }

  private async resolveQrCodeImage(
    dto: UpdatePixSettingsDto,
    pixCopyPaste: string,
  ): Promise<string> {
    const provided = dto.qrCodeImage?.trim();
    if (provided) {
      return provided;
    }

    try {
      return await this.qrCodeGenerator.generate(pixCopyPaste);
    } catch {
      throw new UnprocessableEntityException({
        code: 'PIX_QRCODE_GENERATION_FAILED',
        message:
          'Nao foi possivel gerar o QR Code a partir do codigo copia e cola',
      });
    }
  }

  private toView(settings: {
    amountCents: number;
    pixKey: string;
    receiverName: string;
    receiverCity: string;
    qrCodeImage: string | null;
    pixCopyPaste: string;
    updatedAt: Date;
    updatedById: string | null;
  }): PixSettingsView {
    return {
      amountCents: settings.amountCents,
      pixKey: settings.pixKey,
      receiverName: settings.receiverName,
      receiverCity: settings.receiverCity,
      qrCodeImage: settings.qrCodeImage,
      pixCopyPaste: settings.pixCopyPaste,
      updatedAt: settings.updatedAt,
      updatedById: settings.updatedById,
    };
  }
}
