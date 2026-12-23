import { HttpStatus } from '@nestjs/common';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { ParticipationsService } from './participations.service';

const USER: AuthenticatedUser = {
  id: 'user-1',
  name: 'Maria',
  role: Role.USER,
  isActive: true,
};

const ADMIN: AuthenticatedUser = {
  ...USER,
  id: 'admin-1',
  role: Role.ADMIN,
};

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const NOW = new Date('2026-12-03T18:00:00.000Z');

interface PrismaMock {
  bolaoSettings: { findUnique: jest.Mock };
  paymentSettings: { findUnique: jest.Mock };
  participation: {
    create: jest.Mock;
    findUnique: jest.Mock;
    findUniqueOrThrow: jest.Mock;
    findMany: jest.Mock;
    count: jest.Mock;
    updateMany: jest.Mock;
  };
  game: {
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    deleteMany: jest.Mock;
    findMany: jest.Mock;
    count: jest.Mock;
  };
  user: {
    updateMany: jest.Mock;
  };
  aiGeneration: { generateForUser: jest.Mock };
  $transaction: jest.Mock;
}

function createPrismaMock(): PrismaMock {
  const prisma: PrismaMock = {
    bolaoSettings: { findUnique: jest.fn() },
    paymentSettings: { findUnique: jest.fn() },
    participation: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    game: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    user: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    aiGeneration: { generateForUser: jest.fn() },
    $transaction: jest.fn(),
  };

  prisma.$transaction.mockImplementation(
    (arg: unknown): Promise<unknown> => {
      if (typeof arg === 'function') {
        return (arg as (tx: PrismaMock) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    },
  );

  return prisma;
}

function configuredSettings(prisma: PrismaMock): void {
  prisma.bolaoSettings.findUnique.mockResolvedValue({
    currentContestNumber: 2950,
  });
  prisma.paymentSettings.findUnique.mockResolvedValue({
    amountCents: 1200,
  });
}

function participationRecord() {
  return {
    id: 'participation-1',
    userId: USER.id,
    targetContestNumber: 2950,
    amountCents: 1200,
    paymentStatus: PaymentStatus.PENDING,
    aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
    paidAt: null,
    paidByAdminId: null,
    cancelledAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    games: [
      {
        id: 'game-manual',
        numbers: [5, 10, 23, 33, 42, 53],
        normalizedCombination: '05-10-23-33-42-53',
        origin: GameOrigin.USER,
        algorithmVersion: null,
        createdAt: NOW,
        results: [],
      },
      {
        id: 'game-ai',
        numbers: [2, 14, 25, 31, 45, 59],
        normalizedCombination: '02-14-25-31-45-59',
        origin: GameOrigin.AI,
        algorithmVersion: 'stats-v1',
        createdAt: NOW,
        results: [
          {
            contestId: 'contest-1',
            hits: 4,
            hitNumbers: [5, 14, 31, 45],
            checkedAt: NOW,
            contest: { contestNumber: 2950, status: 'FINALIZADO' },
          },
        ],
      },
    ],
  };
}

describe('ParticipationsService', () => {
  let prisma: PrismaMock;
  let audit: { log: jest.Mock };
  let aiGeneration: { generateForUser: jest.Mock };
  let service: ParticipationsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    aiGeneration = { generateForUser: jest.fn().mockResolvedValue({ aiGenerationStatus: AiGenerationStatus.NOT_STARTED, aiGame: null, error: null }) };
    service = new ParticipationsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      aiGeneration as unknown as import('../ai-generator/ai-generation.service').AiGenerationService,
    );
  });

  describe('create', () => {
    it('cria participacao e jogo manual com numeros ordenados', async () => {
      configuredSettings(prisma);
      prisma.game.findUnique.mockResolvedValue(null);
      prisma.participation.create.mockResolvedValue({
        id: 'participation-1',
        targetContestNumber: 2950,
        amountCents: 1200,
        paymentStatus: PaymentStatus.PENDING,
        aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
        createdAt: NOW,
        updatedAt: NOW,
        paidAt: null,
        cancelledAt: null,
      });
      prisma.game.create.mockResolvedValue({
        id: 'game-manual',
        numbers: [5, 10, 23, 33, 42, 53],
        normalizedCombination: '05-10-23-33-42-53',
        origin: GameOrigin.USER,
        algorithmVersion: null,
        createdAt: NOW,
      });

      const result = await service.create(
        USER,
        { numbers: [53, 5, 42, 10, 33, 23] },
        META,
      );

      expect(result).toMatchObject({
        id: 'participation-1',
        targetContestNumber: 2950,
        amountCents: 1200,
        paymentStatus: PaymentStatus.PENDING,
        manualGame: {
          id: 'game-manual',
          numbers: [5, 10, 23, 33, 42, 53],
          normalizedCombination: '05-10-23-33-42-53',
          result: null,
        },
      });
      expect(prisma.participation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: USER.id,
            targetContestNumber: 2950,
            amountCents: 1200,
          }),
        }),
      );
      expect(prisma.game.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: USER.id,
            participationId: 'participation-1',
            numbers: [5, 10, 23, 33, 42, 53],
            normalizedCombination: '05-10-23-33-42-53',
            origin: GameOrigin.USER,
          }),
        }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PARTICIPATION_CREATED',
          entityId: 'participation-1',
        }),
      );
    });

    it('rejeita combinacao invalida antes de consultar o banco', async () => {
      await expect(
        service.create(USER, { numbers: [1, 2, 3, 4, 5] }, META),
      ).rejects.toMatchObject({
        status: HttpStatus.BAD_REQUEST,
        response: { code: 'INVALID_COMBINATION' },
      });
      expect(prisma.bolaoSettings.findUnique).not.toHaveBeenCalled();
    });

    it('exige concurso atual configurado', async () => {
      prisma.bolaoSettings.findUnique.mockResolvedValue({
        currentContestNumber: null,
      });
      prisma.paymentSettings.findUnique.mockResolvedValue({
        amountCents: 1200,
      });

      await expect(
        service.create(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        response: { code: 'CONTEST_NOT_CONFIGURED' },
      });
      expect(prisma.game.create).not.toHaveBeenCalled();
    });

    it('rejeita combinacao ja existente', async () => {
      configuredSettings(prisma);
      prisma.game.findUnique.mockResolvedValue({ id: 'existing-game' });

      await expect(
        service.create(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'DUPLICATE_COMBINATION' },
      });
      expect(prisma.participation.create).not.toHaveBeenCalled();
    });

    it('rejeita jogo manual igual ao jogo gerado pela IA do participante', async () => {
      configuredSettings(prisma);
      prisma.game.findUnique.mockResolvedValue({
        id: 'game-ai',
        origin: GameOrigin.AI,
        userId: USER.id,
      });

      await expect(
        service.create(USER, { numbers: [2, 14, 25, 31, 45, 59] }, META),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'DUPLICATE_COMBINATION' },
      });

      expect(prisma.game.findUnique).toHaveBeenCalledWith({
        where: { normalizedCombination: '02-14-25-31-45-59' },
        select: { id: true },
      });
      expect(prisma.participation.create).not.toHaveBeenCalled();
      expect(prisma.game.create).not.toHaveBeenCalled();
      expect(aiGeneration.generateForUser).not.toHaveBeenCalled();
    });

    it('converte corrida de unicidade (P2002) em DUPLICATE_COMBINATION', async () => {
      configuredSettings(prisma);
      prisma.game.findUnique.mockResolvedValue(null);
      prisma.participation.create.mockResolvedValue({
        id: 'participation-1',
        targetContestNumber: 2950,
        amountCents: 1200,
        paymentStatus: PaymentStatus.PENDING,
        aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
        createdAt: NOW,
        updatedAt: NOW,
        paidAt: null,
        cancelledAt: null,
      });
      prisma.game.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['normalized_combination'] },
        }),
      );

      await expect(
        service.create(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'DUPLICATE_COMBINATION' },
      });
      expect(audit.log).not.toHaveBeenCalled();
    });
  });

  describe('restoreManualGame', () => {
    function aiGameWithoutManual() {
      return {
        participationId: 'participation-1',
        participation: {
          id: 'participation-1',
          cancelledAt: null,
          games: [{ origin: GameOrigin.AI }],
        },
      };
    }

    function restoredParticipation() {
      return {
        ...participationRecord(),
        user: { id: USER.id, name: USER.name },
      };
    }

    it('adiciona o manual na participacao que ja possui o jogo da IA', async () => {
      prisma.game.findFirst
        .mockResolvedValueOnce(aiGameWithoutManual())
        .mockResolvedValueOnce(null);
      prisma.user.updateMany.mockResolvedValue({ count: 1 });
      prisma.game.deleteMany.mockResolvedValue({ count: 1 });
      prisma.game.findUnique.mockResolvedValue(null);
      prisma.game.create.mockResolvedValue({ id: 'game-manual-new' });
      prisma.participation.findUnique.mockResolvedValue(
        restoredParticipation(),
      );

      const result = await service.restoreManualGame(
        USER,
        { numbers: [53, 5, 42, 10, 33, 23] },
        META,
      );

      expect(prisma.participation.create).not.toHaveBeenCalled();
      expect(prisma.game.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: USER.id,
            participationId: 'participation-1',
            numbers: [5, 10, 23, 33, 42, 53],
            normalizedCombination: '05-10-23-33-42-53',
            origin: GameOrigin.USER,
          }),
        }),
      );
      expect(prisma.game.deleteMany).toHaveBeenCalledWith({
        where: {
          userId: USER.id,
          origin: GameOrigin.USER,
          deletedAt: { not: null },
        },
      });
      expect(result.manualGame).toMatchObject({ id: 'game-manual' });
      expect(result.aiGame).toMatchObject({ id: 'game-ai' });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'MANUAL_GAME_RESTORED',
          entityId: 'game-manual-new',
        }),
      );
    });

    it('recusa quando o usuario ja possui jogo manual ativo em outra participacao', async () => {
      prisma.game.findFirst
        .mockResolvedValueOnce(aiGameWithoutManual())
        .mockResolvedValueOnce({ id: 'manual-active' });

      await expect(
        service.restoreManualGame(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'MANUAL_GAME_ALREADY_EXISTS' },
      });

      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(prisma.game.deleteMany).not.toHaveBeenCalled();
      expect(prisma.game.create).not.toHaveBeenCalled();
      expect(prisma.participation.create).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('recusa quando a participacao da IA ja possui jogo manual', async () => {
      prisma.game.findFirst.mockResolvedValueOnce({
        participationId: 'participation-1',
        participation: {
          id: 'participation-1',
          cancelledAt: null,
          games: [{ origin: GameOrigin.AI }, { origin: GameOrigin.USER }],
        },
      });

      await expect(
        service.restoreManualGame(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'MANUAL_GAME_ALREADY_EXISTS' },
      });

      expect(prisma.game.create).not.toHaveBeenCalled();
      expect(prisma.participation.create).not.toHaveBeenCalled();
    });

    it('recusa quando o usuario ainda esta bloqueado pelo limite de jogo manual', async () => {
      prisma.game.findFirst
        .mockResolvedValueOnce(aiGameWithoutManual())
        .mockResolvedValueOnce(null);
      prisma.user.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.restoreManualGame(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'MANUAL_GAME_ALREADY_CREATED' },
      });

      expect(prisma.game.deleteMany).not.toHaveBeenCalled();
      expect(prisma.game.create).not.toHaveBeenCalled();
      expect(prisma.participation.create).not.toHaveBeenCalled();
    });

    it('recusa quando o usuario nao possui jogo da IA', async () => {
      prisma.game.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.restoreManualGame(
          USER,
          { numbers: [5, 10, 23, 33, 42, 53] },
          META,
        ),
      ).rejects.toMatchObject({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        response: { code: 'AI_GAME_NOT_FOUND' },
      });

      expect(prisma.game.create).not.toHaveBeenCalled();
      expect(prisma.participation.create).not.toHaveBeenCalled();
    });
  });

  describe('listMine', () => {
    it('mapeia jogo manual, jogo AI e resultado do concurso alvo', async () => {
      prisma.participation.count.mockResolvedValue(1);
      prisma.participation.findMany.mockResolvedValue([
        participationRecord(),
      ]);

      const result = await service.listMine(USER.id, {
        page: 1,
        pageSize: 20,
        sort: 'createdAt:desc',
      });

      expect(result.meta).toEqual({
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
      });
      expect(result.data[0].manualGame).toMatchObject({
        id: 'game-manual',
        result: null,
      });
      expect(result.data[0].aiGame).toMatchObject({
        id: 'game-ai',
        result: {
          contestNumber: 2950,
          hits: 4,
          resultLabel: 'QUADRA',
        },
      });
    });
  });

  describe('findOne', () => {
    it('esconde participacao de outro usuario', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        ...participationRecord(),
        user: { id: USER.id, name: USER.name },
      });

      await expect(
        service.findOne({ ...USER, id: 'other-user' }, 'participation-1'),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: { code: 'PARTICIPATION_NOT_FOUND' },
      });
    });

    it('permite que ADMIN veja qualquer participacao', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        ...participationRecord(),
        user: { id: USER.id, name: USER.name },
      });

      const result = await service.findOne(ADMIN, 'participation-1');

      expect(result.user).toEqual({ id: USER.id, name: USER.name });
      expect(result.paidByAdminId).toBeNull();
    });
  });

  describe('cancel', () => {
    it('cancela uma participacao PENDING e audita', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PENDING,
        cancelledAt: null,
      });
      prisma.participation.updateMany.mockResolvedValue({ count: 1 });
      prisma.participation.findUniqueOrThrow.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.CANCELLED,
        cancelledAt: NOW,
      });

      const result = await service.cancel(ADMIN, 'participation-1', META);

      expect(prisma.participation.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            paymentStatus: PaymentStatus.PENDING,
            cancelledAt: null,
          }),
          data: expect.objectContaining({
            paymentStatus: PaymentStatus.CANCELLED,
          }),
        }),
      );
      expect(result).toMatchObject({
        participationId: 'participation-1',
        paymentStatus: PaymentStatus.CANCELLED,
        alreadyCancelled: false,
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PARTICIPATION_CANCELLED' }),
      );
    });

    it('rejeita cancelamento de participacao PAID', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PAID,
        cancelledAt: null,
      });

      await expect(
        service.cancel(ADMIN, 'participation-1', META),
      ).rejects.toMatchObject({
        status: HttpStatus.CONFLICT,
        response: { code: 'PAYMENT_ALREADY_PAID' },
      });
      expect(prisma.participation.updateMany).not.toHaveBeenCalled();
    });

    it('e idempotente quando ja esta CANCELLED', async () => {
      prisma.participation.findUnique.mockResolvedValue({
        id: 'participation-1',
        paymentStatus: PaymentStatus.CANCELLED,
        cancelledAt: NOW,
      });

      const result = await service.cancel(ADMIN, 'participation-1', META);

      expect(result.alreadyCancelled).toBe(true);
      expect(prisma.participation.updateMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('retorna 404 quando a participacao nao existe', async () => {
      prisma.participation.findUnique.mockResolvedValue(null);

      await expect(
        service.cancel(ADMIN, 'missing', META),
      ).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: { code: 'PARTICIPATION_NOT_FOUND' },
      });
    });
  });
});
