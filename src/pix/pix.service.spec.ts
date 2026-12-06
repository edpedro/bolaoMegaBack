import { HttpStatus } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { PixQrCodeGenerator } from './pix-qrcode.generator';
import { PixPayloadGenerator } from './pix-payload-generator';
import { PixService } from './pix.service';

const ADMIN: AuthenticatedUser = {
  id: 'admin-1',
  name: 'Admin',
  role: Role.ADMIN,
  isActive: true,
};

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const NOW = new Date('2026-12-03T18:00:00.000Z');

const SETTINGS = {
  id: 'singleton',
  amountCents: 1200,
  pixKey: 'bolao@exemplo.com',
  receiverName: 'Joao Souza',
  receiverCity: 'SAO PAULO',
  qrCodeImage: 'data:image/png;base64,generated',
  pixCopyPaste: '00020126...payload-emv...',
  updatedAt: NOW,
  updatedById: ADMIN.id,
};

const DTO = {
  pixKey: 'bolao@exemplo.com',
  receiverName: 'Joao Souza',
  receiverCity: 'SAO PAULO',
  pixCopyPaste: '000201...',
  amountCents: 1200,
};

describe('PixService', () => {
  let prisma: { paymentSettings: { findUnique: jest.Mock; upsert: jest.Mock } };
  let audit: { log: jest.Mock };
  let generator: { generate: jest.Mock };
  let payloadGenerator: { gerar: jest.Mock };
  let service: PixService;

  beforeEach(() => {
    prisma = {
      paymentSettings: { findUnique: jest.fn(), upsert: jest.fn() },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    generator = {
      generate: jest
        .fn()
        .mockResolvedValue('data:image/png;base64,generated'),
    };
    payloadGenerator = {
      gerar: jest.fn().mockReturnValue('00020126...payload-emv...'),
    };
    service = new PixService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      generator as unknown as PixQrCodeGenerator,
      payloadGenerator as unknown as PixPayloadGenerator,
    );
  });

  it('retorna 422 quando a configuracao nao existe', async () => {
    prisma.paymentSettings.findUnique.mockResolvedValue(null);

    await expect(service.getSettings()).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      response: { code: 'PAYMENT_SETTINGS_NOT_CONFIGURED' },
    });
  });

  it('gera o QR Code quando a imagem nao e enviada', async () => {
    prisma.paymentSettings.upsert.mockResolvedValue(SETTINGS);

    const result = await service.update(ADMIN, DTO, META);

    expect(payloadGenerator.gerar).toHaveBeenCalledWith(
      expect.objectContaining({
        chave: DTO.pixKey,
        nome: DTO.receiverName,
        cidade: DTO.receiverCity,
        valorCents: DTO.amountCents,
      }),
    );
    expect(generator.generate).toHaveBeenCalledWith(
      '00020126...payload-emv...',
    );
    expect(prisma.paymentSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          pixCopyPaste: '00020126...payload-emv...',
          qrCodeImage: 'data:image/png;base64,generated',
          updatedById: ADMIN.id,
        }),
      }),
    );
    expect(result.qrCodeImage).toBe('data:image/png;base64,generated');
    expect(result.pixCopyPaste).toBe('00020126...payload-emv...');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PIX_SETTINGS_UPDATED' }),
    );
  });

  it('mantem a imagem enviada pelo ADMIN', async () => {
    prisma.paymentSettings.upsert.mockResolvedValue({
      ...SETTINGS,
      qrCodeImage: 'data:image/png;base64,uploaded',
    });

    await service.update(
      ADMIN,
      { ...DTO, qrCodeImage: 'data:image/png;base64,uploaded' },
      META,
    );

    expect(generator.generate).not.toHaveBeenCalled();
    expect(prisma.paymentSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          qrCodeImage: 'data:image/png;base64,uploaded',
        }),
      }),
    );
  });

  it('retorna 422 quando o QR Code nao pode ser gerado', async () => {
    generator.generate.mockRejectedValue(new Error('falha'));

    await expect(service.update(ADMIN, DTO, META)).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      response: { code: 'PIX_QRCODE_GENERATION_FAILED' },
    });
    expect(prisma.paymentSettings.upsert).not.toHaveBeenCalled();
  });
});
