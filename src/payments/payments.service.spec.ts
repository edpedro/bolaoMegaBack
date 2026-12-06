import { HttpStatus } from '@nestjs/common';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { AiGenerationService } from '../ai-generator/ai-generation.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from './payments.service';

const ADMIN: AuthenticatedUser = {
  id: 'admin-1',
  name: 'Admin',
  role: Role.ADMIN,
  isActive: true,
};

const USER: AuthenticatedUser = {
  id: 'user-1',
  name: 'Maria',
  role: Role.USER,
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
  qrCodeImage: 'data:image/png;base64,abc',
  pixCopyPaste: '000201...',
  updatedAt: NOW,
  updatedById: 'admin-1',
};

interface PrismaMock {
  paymentSettings: { findUnique: jest.Mock };
  participation: {
    findUnique: jest.Mock;
    findUniqueOrThrow: jest.Mock;
    findMany: jest.Mock;
    count: jest.Mock;
    updateMany: jest.Mock;
  };
  $transaction: jest.Mock;
}

function createPrismaMock(): PrismaMock {
  const prisma: PrismaMock = {
    paymentSettings: { findUnique: jest.fn() },
    participation: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  prisma.$transaction.mockImplementation((arg: unknown): Promise<unknown> => {
    if (typeof arg === 'function') {
      return (arg as (tx: PrismaMock) => Promise<unknown>)(prisma);
    }
    return Promise.all(arg as Promise<unknown>[]);
  });

  return prisma;
}

function participationDetail(
  overrides: Partial<{
    paymentStatus: PaymentStatus;
    aiGenerationStatus: AiGenerationStatus;
    userId: string;
  }> = {},
) {
  return {
    id: 'participation-1',
    userId: USER.id,
    targetContestNumber: 2950,
    amountCents: 1200,
    paymentStatus: PaymentStatus.PENDING,
    aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
    createdAt: NOW,
    updatedAt: NOW,
    paidAt: null,
    paidByAdminId: null,
    cancelledAt: null,
    games: [
      {
        id: 'game-manual',
        numbers: [5, 10, 23, 33, 42, 53],
        normalizedCombination: '05-10-23-33-42-53',
        origin: GameOrigin.USER,
        algorithmVersion: null,
        createdAt: NOW,
      },
    ],
    ...overrides,
  };
}

function paidDetail() {
  return {
    ...participationDetail({
      paymentStatus: PaymentStatus.PAID,
      aiGenerationStatus: AiGenerationStatus.DONE,
    }),
    paidAt: NOW,
    paidByAdminId: ADMIN.id,
    games: [
      {
        id: 'game-manual',
        numbers: [5, 10, 23, 33, 42, 53],
        normalizedCombination: '05-10-23-33-42-53',
        origin: GameOrigin.USER,
        algorithmVersion: null,
        createdAt: NOW,
      },
      {
        id: 'game-ai',
        numbers: [2, 14, 25, 31, 45, 59],
        normalizedCombination: '02-14-25-31-45-59',
        origin: GameOrigin.AI,
        algorithmVersion: 'stats-v1',
        createdAt: NOW,
      },
    ],
  };
}

describe('PaymentsService', () => {
  let prisma: PrismaMock;
  let audit: { log: jest.Mock };
  let aiGeneration: { dispatch: jest.Mock };
  let service: PaymentsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    aiGeneration = { dispatch: jest.fn() };
    service = new PaymentsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      aiGeneration as unknown as AiGenerationService,
    );
  });

  describe('getSettings', () => {
    it('retorna a configuracao de PIX', async () => {
      prisma.paymentSettings.findUnique.mockResolvedValue(SETTINGS);

      const result = await service.getSettings();

      expect(result).toMatchObject({
        amountCents: 1200,
        pixKey: 'bolao@exemplo.com',
        receiverCity: 'SAO PAULO',
      });
    });

    it('retorna 422 quando nao configurado', async () => {
      prisma.paymentSettings.findUnique.mockResolvedValue(null);

      await expect(service.getSettings()).rejects.toMatchObject({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        response: { code: 'PAYMENT_SETTINGS_NOT_CONFIGURED' },
      });
    });
  });

  describe('getParticipationPayment', () => {
    it('retorna PIX para participacao PENDING do dono', async () => {
      prisma.participation.findUnique.mockResolvedValue(participationDetail());
      prisma.paymentSettings.findUnique.mockResolvedValue(SETTINGS);

      const result = await service.getParticipationPayment(
        USER,
        'participation-1',
      );

      expect(result).toMatchObject({
        participationId: 'participation-1',
        paymentStatus: PaymentStatus.PENDING,
        manualNumbers: [5, 10, 23, 33, 42, 53],
        aiGame: null,
        pix: { pixKey: 'bolao@exemplo.com' },
      });
    });

    it('nao retorna PIX quando ja esta PAID', async () => {
      prisma.participation.findUnique.mockResolvedValue(paidDetail());

      const result = await service.getParticipationPayment(
        USER,
        'participation-1',
      );

      expect(result.pix).toBeNull();
      expect(result.aiGame).toMatchObject({ id: 'game-ai' });
      expect(prisma.paymentSettings.findUnique).not.toHaveBeenCalled();
    });

    it('esconde participacao de outro usuario', async () => {
      prisma.participation.findUnique.mockResolvedValue(participationDetail());

      await expect(
        service.getParticipationPayment(
          { ...USER, id: 'other-user' },
          'participation-1',
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: { code: 'PARTICIPATION_NOT_FOUND' },
      });
    });

    it('permite que ADMIN consulte qualquer participacao', async () => {
      prisma.participation.findUnique.mockResolvedValue(participationDetail());
      prisma.paymentSettings.findUnique.mockResolvedValue(SETTINGS);

      const result = await service.getParticipationPayment(
        ADMIN,
        'participation-1',
      );

      expect(result.participationId).toBe('participation-1');
    });
  });

  describe('listAdmin', () => {
    it('lista e mapeia os jogos manual e AI', async () => {
      prisma.participation.count.mockResolvedValue(1);
      prisma.participation.findMany.mockResolvedValue([
        {
          ...participationDetail({
            paymentStatus: PaymentStatus.PAID,
            aiGenerationStatus: AiGenerationStatus.DONE,
          }),
          paidAt: NOW,
          user: { id: USER.id, name: USER.name },
          games: [
            { numbers: [5, 10, 23, 33, 42, 53], origin: GameOrigin.USER },
            { numbers: [2, 14, 25, 31, 45, 59], origin: GameOrigin.AI },
          ],
        },
      ]);

      const result = await service.listAdmin({
        page: 1,
        pageSize: 20,
        status: PaymentStatus.PAID,
        search: 'maria',
        sort: 'createdAt:desc',
      });

      expect(prisma.participation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            paymentStatus: PaymentStatus.PAID,
            user: { name: { contains: 'maria', mode: 'insensitive' } },
          },
        }),
      );
      expect(result.data[0]).toMatchObject({
        participantName: 'Maria',
        manualNumbers: [5, 10, 23, 33, 42, 53],
        aiNumbers: [2, 14, 25, 31, 45, 59],
      });
    });

    it('filtra por periodo inclusivo', async () => {
      prisma.participation.count.mockResolvedValue(0);
      prisma.participation.findMany.mockResolvedValue([]);

      await service.listAdmin({
        page: 1,
        pageSize: 20,
        from: '2026-12-01',
        to: '2026-12-03',
        sort: 'createdAt:desc',
      });

      const where = prisma.participation.findMany.mock.calls[0][0]
        .where as Prisma.ParticipationWhereInput;
      expect(where.createdAt).toEqual({
        gte: new Date('2026-12-01'),
        lte: new Date('2026-12-03T23:59:59.999Z'),
      });
    });
  });

  describe('confirm', () => {
    it('confirma o pagamento, audita e dispara a geracao AI', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PENDING,
        paidAt: null,
        paidByAdminId: null,
        aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
        cancelledAt: null,
      });
      prisma.participation.updateMany.mockResolvedValue({ count: 1 });
      prisma.participation.findUniqueOrThrow.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PAID,
        paidAt: NOW,
        paidByAdminId: ADMIN.id,
        aiGenerationStatus: AiGenerationStatus.PENDING,
        cancelledAt: null,
      });
      aiGeneration.dispatch.mockResolvedValue({
        aiGenerationStatus: AiGenerationStatus.DONE,
        aiGame: {
          id: 'game-ai',
          numbers: [2, 14, 25, 31, 45, 59],
          algorithmVersion: 'stats-v1',
        },
        error: null,
      });

      const result = await service.confirm(
        ADMIN,
        'participation-1',
        { note: 'PIX conferido' },
        META,
      );

      expect(prisma.participation.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            paymentStatus: PaymentStatus.PENDING,
            cancelledAt: null,
          }),
          data: expect.objectContaining({
            paymentStatus: PaymentStatus.PAID,
            paidByAdminId: ADMIN.id,
            aiGenerationStatus: AiGenerationStatus.PENDING,
          }),
        }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PAYMENT_CONFIRMED',
          metadata: { note: 'PIX conferido' },
        }),
      );
      expect(aiGeneration.dispatch).toHaveBeenCalledWith(
        'participation-1',
        META,
        ADMIN.id,
      );
      expect(result).toMatchObject({
        alreadyConfirmed: false,
        paymentStatus: PaymentStatus.PAID,
        aiGenerationStatus: AiGenerationStatus.DONE,
        aiGame: { id: 'game-ai' },
      });
    });

    it('e idempotente quando o pagamento ja esta PAID', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PAID,
        paidAt: NOW,
        paidByAdminId: ADMIN.id,
        aiGenerationStatus: AiGenerationStatus.DONE,
        cancelledAt: null,
      });
      aiGeneration.dispatch.mockResolvedValue({
        aiGenerationStatus: AiGenerationStatus.DONE,
        aiGame: {
          id: 'game-ai',
          numbers: [2, 14, 25, 31, 45, 59],
          algorithmVersion: 'stats-v1',
        },
        error: null,
      });

      const result = await service.confirm(
        ADMIN,
        'participation-1',
        {},
        META,
      );

      expect(result.alreadyConfirmed).toBe(true);
      expect(prisma.participation.updateMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('rejeita participacao cancelada', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.CANCELLED,
        paidAt: null,
        paidByAdminId: null,
        aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
        cancelledAt: NOW,
      });

      await expect(
        service.confirm(ADMIN, 'participation-1', {}, META),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'PAYMENT_CANCELLED' },
      });
      expect(aiGeneration.dispatch).not.toHaveBeenCalled();
    });

    it('retorna 404 quando a participacao nao existe', async () => {
      prisma.participation.findUnique.mockResolvedValue(null);

      await expect(
        service.confirm(ADMIN, 'missing', {}, META),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: { code: 'PARTICIPATION_NOT_FOUND' },
      });
    });

    it('mantem o pagamento PAID quando a geracao AI falha', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PENDING,
        paidAt: null,
        paidByAdminId: null,
        aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
        cancelledAt: null,
      });
      prisma.participation.updateMany.mockResolvedValue({ count: 1 });
      prisma.participation.findUniqueOrThrow.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PAID,
        paidAt: NOW,
        paidByAdminId: ADMIN.id,
        aiGenerationStatus: AiGenerationStatus.PENDING,
        cancelledAt: null,
      });
      aiGeneration.dispatch.mockRejectedValue(new Error('banco fora'));

      const result = await service.confirm(
        ADMIN,
        'participation-1',
        {},
        META,
      );

      expect(result.paymentStatus).toBe(PaymentStatus.PAID);
      expect(result.aiGenerationStatus).toBe(AiGenerationStatus.FAILED);
      expect(result.aiError).toBe('banco fora');
    });
  });
});
