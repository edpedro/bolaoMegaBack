import { AiGenerationStatus, GameOrigin, PaymentStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { RequestMeta } from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { AiGenerationService } from './ai-generation.service';
import { CombinationGenerator } from './interfaces/combination-generator.interface';

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const NOW = new Date('2026-12-03T18:00:00.000Z');

interface PrismaMock {
  participation: {
    findUnique: jest.Mock;
    updateMany: jest.Mock;
  };
  game: {
    findFirst: jest.Mock;
    create: jest.Mock;
  };
  user: {
    updateMany: jest.Mock;
  };
}

function createPrismaMock(): PrismaMock {
  return {
    participation: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    game: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    user: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

function participationRecord(
  overrides: Partial<{
    paymentStatus: PaymentStatus;
    aiGenerationStatus: AiGenerationStatus;
    cancelledAt: Date | null;
  }> = {},
) {
  return {
    id: 'participation-1',
    userId: 'user-1',
    paymentStatus: PaymentStatus.PAID,
    aiGenerationStatus: AiGenerationStatus.PENDING,
    cancelledAt: null,
    ...overrides,
  };
}

describe('AiGenerationService', () => {
  let prisma: PrismaMock;
  let audit: { log: jest.Mock };
  let config: { get: jest.Mock };
  let generator: { generate: jest.Mock };
  let service: AiGenerationService;

  beforeEach(() => {
    prisma = createPrismaMock();
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    config = {
      get: jest.fn((key: string, fallback?: string) =>
        key === 'AI_MAX_ATTEMPTS' ? '3' : fallback,
      ),
    };
    generator = { generate: jest.fn() };
    service = new AiGenerationService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      config as never,
      generator as CombinationGenerator,
    );
  });

  it('nao gera jogo quando o pagamento nao esta confirmado', async () => {
    prisma.participation.findUnique.mockResolvedValue(
      participationRecord({
        paymentStatus: PaymentStatus.PENDING,
        aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
      }),
    );
    prisma.game.findFirst.mockResolvedValue(null);

    const result = await service.dispatch('participation-1', META, 'admin-1');

    expect(result).toEqual({
      aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
      aiGame: null,
      error: null,
    });
    expect(prisma.participation.updateMany).not.toHaveBeenCalled();
    expect(generator.generate).not.toHaveBeenCalled();
  });

  it('gera, cria jogo AI e marca a participacao como DONE', async () => {
    prisma.participation.findUnique.mockResolvedValue(participationRecord());
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    prisma.game.findFirst.mockResolvedValue(null);
    generator.generate.mockResolvedValue({
      numbers: [59, 2, 14, 25, 31, 45],
      algorithmVersion: 'stats-v1',
    });
    prisma.game.create.mockResolvedValue({
      id: 'game-ai',
      numbers: [2, 14, 25, 31, 45, 59],
      algorithmVersion: 'stats-v1',
    });

    const result = await service.dispatch('participation-1', META, 'admin-1');

    expect(result).toEqual({
      aiGenerationStatus: AiGenerationStatus.DONE,
      aiGame: {
        id: 'game-ai',
        numbers: [2, 14, 25, 31, 45, 59],
        algorithmVersion: 'stats-v1',
      },
      error: null,
    });
    expect(prisma.game.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          participationId: 'participation-1',
          numbers: [2, 14, 25, 31, 45, 59],
          normalizedCombination: '02-14-25-31-45-59',
          origin: GameOrigin.AI,
          algorithmVersion: 'stats-v1',
        }),
      }),
    );
    expect(prisma.participation.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'participation-1' },
        data: { aiGenerationStatus: AiGenerationStatus.DONE },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'GAME_AI_GENERATED' }),
    );
  });

  it('tenta outra combinacao quando a gerada ja existe', async () => {
    prisma.participation.findUnique.mockResolvedValue(participationRecord());
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    prisma.game.findFirst.mockResolvedValue(null);
    generator.generate
      .mockResolvedValueOnce({
        numbers: [5, 10, 23, 33, 42, 53],
        algorithmVersion: 'stats-v1',
      })
      .mockResolvedValueOnce({
        numbers: [2, 14, 25, 31, 45, 59],
        algorithmVersion: 'stats-v1',
      });
    prisma.game.create
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['normalizedCombination'] },
        }),
      )
      .mockResolvedValueOnce({
        id: 'game-ai',
        numbers: [2, 14, 25, 31, 45, 59],
        algorithmVersion: 'stats-v1',
      });

    const result = await service.dispatch('participation-1', META);

    expect(generator.generate).toHaveBeenCalledTimes(2);
    expect(prisma.game.create).toHaveBeenCalledTimes(2);
    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.DONE);
  });

  it('nao persiste a mesma combinacao do jogo manual e tenta novamente', async () => {
    prisma.participation.findUnique.mockResolvedValue(participationRecord());
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    prisma.game.findFirst.mockResolvedValue(null);
    generator.generate
      .mockResolvedValueOnce({
        numbers: [5, 10, 23, 33, 42, 53],
        algorithmVersion: 'stats-v1',
      })
      .mockResolvedValueOnce({
        numbers: [2, 14, 25, 31, 45, 59],
        algorithmVersion: 'stats-v1',
      });
    prisma.game.create
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['normalized_combination'] },
        }),
      )
      .mockResolvedValueOnce({
        id: 'game-ai',
        numbers: [2, 14, 25, 31, 45, 59],
        algorithmVersion: 'stats-v1',
      });

    const result = await service.dispatch('participation-1', META);

    expect(generator.generate).toHaveBeenCalledTimes(2);
    expect(prisma.game.create).toHaveBeenCalledTimes(2);

    const primeiraTentativa = prisma.game.create.mock.calls[0][0];
    const segundaTentativa = prisma.game.create.mock.calls[1][0];
    expect(primeiraTentativa.data.normalizedCombination).toBe(
      '05-10-23-33-42-53',
    );
    expect(segundaTentativa.data.normalizedCombination).toBe(
      '02-14-25-31-45-59',
    );
    expect(segundaTentativa.data.normalizedCombination).not.toBe(
      primeiraTentativa.data.normalizedCombination,
    );
    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.DONE);
    expect(result.aiGame).toMatchObject({ id: 'game-ai' });
  });

  it('nao cria um segundo jogo AI quando a unicidade detecta um jogo existente', async () => {
    prisma.participation.findUnique.mockResolvedValue(participationRecord());
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    const jogoAiExistente = {
      id: 'game-ai-existing',
      numbers: [2, 14, 25, 31, 45, 59],
      normalizedCombination: '02-14-25-31-45-59',
      origin: GameOrigin.AI,
      algorithmVersion: 'stats-v1',
      createdAt: NOW,
    };
    prisma.game.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(jogoAiExistente);
    generator.generate.mockResolvedValue({
      numbers: [2, 14, 25, 31, 45, 59],
      algorithmVersion: 'stats-v1',
    });
    prisma.game.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['userId', 'origin'] },
      }),
    );

    const result = await service.dispatch('participation-1', META);

    expect(generator.generate).toHaveBeenCalledTimes(1);
    expect(prisma.game.create).toHaveBeenCalledTimes(1);
    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.DONE);
    expect(result.aiGame).toEqual(jogoAiExistente);
    expect(prisma.participation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'participation-1' },
        data: { aiGenerationStatus: AiGenerationStatus.DONE },
      }),
    );
  });

  it('marca FAILED quando o gerador esta indisponivel', async () => {
    prisma.participation.findUnique.mockResolvedValue(participationRecord());
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    prisma.game.findFirst.mockResolvedValue(null);
    generator.generate.mockRejectedValue(
      new Error('Motor de geracao estatistica ainda nao disponivel'),
    );

    const result = await service.dispatch('participation-1', META, 'admin-1');

    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.FAILED);
    expect(result.aiGame).toBeNull();
    expect(result.error).toContain('nao disponivel');
    expect(prisma.participation.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { aiGenerationStatus: AiGenerationStatus.FAILED },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'GAME_AI_FAILED' }),
    );
  });

  it('marca FAILED apos esgotar as tentativas de combinacao inedita', async () => {
    prisma.participation.findUnique.mockResolvedValue(participationRecord());
    prisma.participation.updateMany.mockResolvedValue({ count: 1 });
    prisma.game.findFirst.mockResolvedValue(null);
    generator.generate.mockResolvedValue({
      numbers: [5, 10, 23, 33, 42, 53],
      algorithmVersion: 'stats-v1',
    });
    prisma.game.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['normalizedCombination'] },
      }),
    );

    const result = await service.dispatch('participation-1', META);

    expect(generator.generate).toHaveBeenCalledTimes(3);
    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.FAILED);
  });

  it('nao gera novamente quando ja existe jogo AI', async () => {
    prisma.participation.findUnique.mockResolvedValue(
      participationRecord({ aiGenerationStatus: AiGenerationStatus.DONE }),
    );
    prisma.game.findFirst.mockResolvedValue({
      id: 'game-ai',
      numbers: [2, 14, 25, 31, 45, 59],
      algorithmVersion: 'stats-v1',
    });

    const result = await service.dispatch('participation-1', META);

    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.DONE);
    expect(generator.generate).not.toHaveBeenCalled();
    expect(prisma.participation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'participation-1' },
        data: { aiGenerationStatus: AiGenerationStatus.DONE },
      }),
    );
  });

  it('retorna o estado atual quando outra requisicao assumiu a geracao', async () => {
    prisma.participation.findUnique.mockResolvedValue({
      id: 'participation-1',
      userId: 'user-1',
      paymentStatus: PaymentStatus.PAID,
      aiGenerationStatus: AiGenerationStatus.PROCESSING,
      cancelledAt: null,
    });
    prisma.participation.updateMany.mockResolvedValue({ count: 0 });
    prisma.game.findFirst.mockResolvedValue(null);

    const result = await service.dispatch('participation-1', META);

    expect(result.aiGenerationStatus).toBe(AiGenerationStatus.PROCESSING);
    expect(generator.generate).not.toHaveBeenCalled();
  });
});
