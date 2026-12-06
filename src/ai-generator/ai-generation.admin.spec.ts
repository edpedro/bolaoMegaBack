import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { AiGenerationService } from './ai-generation.service';
import { CombinationGenerator } from './interfaces/combination-generator.interface';

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const ACTOR = { id: 'admin-1' } as AuthenticatedUser;
const NOW = new Date('2026-12-03T18:00:00.000Z');

describe('AiGenerationService (admin)', () => {
  let prisma: {
    user: { findUnique: jest.Mock; updateMany: jest.Mock };
    participation: { findUnique: jest.Mock; updateMany: jest.Mock };
    game: {
      findFirst: jest.Mock;
      create: jest.Mock;
      count: jest.Mock;
      findMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let audit: { log: jest.Mock };
  let generator: { generate: jest.Mock };
  let service: AiGenerationService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ aiGameGeneratedAt: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      participation: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      game: {
        findFirst: jest.fn(),
        create: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (arg: unknown): Promise<unknown> => {
        if (typeof arg === 'function') {
          return (arg as (tx: unknown) => Promise<unknown>)(prisma);
        }
        return Promise.all(arg as Promise<unknown>[]);
      },
    );

    audit = { log: jest.fn().mockResolvedValue(undefined) };
    generator = {
      generate: jest.fn().mockResolvedValue({
        numbers: [1, 2, 3, 4, 5, 6],
        algorithmVersion: 'stats-v1',
      }),
    };

    service = new AiGenerationService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      { get: jest.fn((_key: string, fallback?: string) => fallback) } as never,
      generator as CombinationGenerator,
    );
  });

  it('rejeita reprocessamento de participacao inexistente', async () => {
    prisma.participation.findUnique.mockResolvedValue(null);

    await expect(
      service.regenerate(ACTOR, 'missing', META),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejeita reprocessamento sem pagamento confirmado', async () => {
    prisma.participation.findUnique.mockResolvedValue({
      id: 'participation-1',
      paymentStatus: PaymentStatus.PENDING,
      aiGenerationStatus: AiGenerationStatus.FAILED,
      cancelledAt: null,
    });

    await expect(
      service.regenerate(ACTOR, 'participation-1', META),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejeita reprocessamento quando ja existe jogo AI', async () => {
    prisma.participation.findUnique.mockResolvedValue({
      id: 'participation-1',
      paymentStatus: PaymentStatus.PAID,
      aiGenerationStatus: AiGenerationStatus.FAILED,
      cancelledAt: null,
    });
    prisma.game.findFirst.mockResolvedValue({ id: 'game-1' });

    await expect(
      service.regenerate(ACTOR, 'participation-1', META),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('so permite reprocessar quando o status anterior e FAILED', async () => {
    prisma.participation.findUnique.mockResolvedValue({
      id: 'participation-1',
      paymentStatus: PaymentStatus.PAID,
      aiGenerationStatus: AiGenerationStatus.FAILED,
      cancelledAt: null,
    });
    prisma.game.findFirst.mockResolvedValue(null);

    await expect(
      service.regenerate(ACTOR, 'participation-1', META),
    ).resolves.toBeDefined();
  });

  it('rejeita reprocessamento quando o status anterior e DONE', async () => {
    prisma.participation.findUnique.mockResolvedValue({
      id: 'participation-1',
      paymentStatus: PaymentStatus.PAID,
      aiGenerationStatus: AiGenerationStatus.DONE,
      cancelledAt: null,
    });
    prisma.game.findFirst.mockResolvedValue(null);

    await expect(
      service.regenerate(ACTOR, 'participation-1', META),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reprocessa uma geracao que falhou', async () => {
    prisma.participation.findUnique
      .mockResolvedValueOnce({
        id: 'participation-1',
        paymentStatus: PaymentStatus.PAID,
        aiGenerationStatus: AiGenerationStatus.FAILED,
        cancelledAt: null,
      })
      .mockResolvedValueOnce({
        id: 'participation-1',
        userId: 'user-1',
        paymentStatus: PaymentStatus.PAID,
        aiGenerationStatus: AiGenerationStatus.PENDING,
        cancelledAt: null,
      });
    prisma.game.findFirst.mockResolvedValue(null);
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    prisma.game.create.mockResolvedValue({
      id: 'game-1',
      participationId: 'participation-1',
      numbers: [1, 2, 3, 4, 5, 6],
      normalizedCombination: '01-02-03-04-05-06',
      algorithmVersion: 'stats-v1',
      createdAt: NOW,
    });

    const result = await service.regenerate(ACTOR, 'participation-1', META);

    expect(result).toMatchObject({
      aiGenerationStatus: AiGenerationStatus.DONE,
      error: null,
    });
    expect(result.aiGame?.id).toBe('game-1');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'GAME_AI_REGENERATION_REQUESTED' }),
    );
  });

  it('lista jogos AI com dados do participante e paginacao', async () => {
    prisma.game.count.mockResolvedValue(1);
    prisma.game.findMany.mockResolvedValue([
      {
        id: 'game-1',
        participationId: 'participation-1',
        numbers: [1, 2, 3, 4, 5, 6],
        normalizedCombination: '01-02-03-04-05-06',
        algorithmVersion: 'stats-v1',
        createdAt: NOW,
        participation: {
          targetContestNumber: 2950,
          paymentStatus: PaymentStatus.PAID,
          aiGenerationStatus: AiGenerationStatus.DONE,
          user: { id: 'user-1', name: 'Ana' },
        },
      },
    ]);

    const result = await service.listAiGames({
      page: 1,
      pageSize: 20,
      search: 'Ana',
      contestNumber: 2950,
      sort: 'createdAt:desc',
    });

    expect(prisma.game.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          deletedAt: null,
          origin: GameOrigin.AI,
          participation: {
            is: {
              targetContestNumber: 2950,
              user: { name: { contains: 'Ana', mode: 'insensitive' } },
            },
          },
        },
      }),
    );
    expect(result.meta).toEqual({
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
    });
    expect(result.data[0]).toMatchObject({
      id: 'game-1',
      participantName: 'Ana',
      targetContestNumber: 2950,
    });
  });
});
