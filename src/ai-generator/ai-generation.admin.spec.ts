import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
  Role,
} from '@prisma/client';
import { Workbook } from 'exceljs';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { encryptCpf } from '../common/utils/cpf.util';
import { PrismaService } from '../prisma/prisma.service';
import { AiGenerationService } from './ai-generation.service';
import { CombinationGenerator } from './interfaces/combination-generator.interface';

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const ACTOR = { id: 'admin-1' } as AuthenticatedUser;
const NOW = new Date('2026-12-03T18:00:00.000Z');
const CPF_ENC_KEY = Buffer.alloc(32, 7).toString('base64');

describe('AiGenerationService (admin)', () => {
  let prisma: {
    user: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      updateMany: jest.Mock;
    };
    participation: {
      findUnique: jest.Mock;
      updateMany: jest.Mock;
      findMany: jest.Mock;
    };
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
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      participation: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn(),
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
      {
        get: jest.fn((_key: string, fallback?: string) => fallback),
        getOrThrow: jest.fn((key: string) => {
          if (key === 'CPF_ENC_KEY') {
            return CPF_ENC_KEY;
          }
          throw new Error(`Variavel ausente: ${key}`);
        }),
      } as never,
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

  it('exporta planilha com todos os jogos manuais e IA, nomes, CPFs e status e usuarios sem participacao', async () => {
    prisma.game.findMany.mockResolvedValue([
      {
        id: 'game-manual-1',
        numbers: [1, 2, 3, 4, 5, 6],
        origin: GameOrigin.USER,
        algorithmVersion: null,
        createdAt: NOW,
        participation: {
          targetContestNumber: 2950,
          paymentStatus: PaymentStatus.PENDING,
          aiGenerationStatus: AiGenerationStatus.NOT_STARTED,
          amountCents: 1200,
          createdAt: NOW,
          paidAt: null,
          cancelledAt: null,
          user: {
            name: 'Ana',
            cpfEncrypted: encryptCpf('11144477735', CPF_ENC_KEY),
          },
        },
      },
      {
        id: 'game-manual-2',
        numbers: [7, 8, 9, 10, 11, 12],
        origin: GameOrigin.USER,
        algorithmVersion: null,
        createdAt: NOW,
        participation: {
          targetContestNumber: 2950,
          paymentStatus: PaymentStatus.PAID,
          aiGenerationStatus: AiGenerationStatus.DONE,
          amountCents: 1200,
          createdAt: NOW,
          paidAt: NOW,
          cancelledAt: null,
          user: {
            name: 'Bruno',
            cpfEncrypted: encryptCpf('52998224725', CPF_ENC_KEY),
          },
        },
      },
      {
        id: 'game-ai-2',
        numbers: [13, 14, 15, 16, 17, 18],
        origin: GameOrigin.AI,
        algorithmVersion: 'stats-v1',
        createdAt: NOW,
        participation: {
          targetContestNumber: 2950,
          paymentStatus: PaymentStatus.PAID,
          aiGenerationStatus: AiGenerationStatus.DONE,
          amountCents: 1200,
          createdAt: NOW,
          paidAt: NOW,
          cancelledAt: null,
          user: {
            name: 'Bruno',
            cpfEncrypted: encryptCpf('52998224725', CPF_ENC_KEY),
          },
        },
      },
    ]);
    prisma.user.findMany.mockResolvedValue([
      {
        name: 'Carla',
        cpfEncrypted: encryptCpf('39053344705', CPF_ENC_KEY),
      },
    ]);

    const result = await service.exportGames(
      ACTOR,
      { page: 1, pageSize: 20, sort: 'createdAt:desc' },
      META,
    );

    expect(result.total).toBe(4);
    expect(result.filename).toMatch(/^bolao-jogos-.*\.xlsx$/);

    const workbook = new Workbook();
    await workbook.xlsx.load(
      result.buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
    );
    const sheet = workbook.getWorksheet('Jogos');
    expect(sheet).toBeDefined();
    expect(sheet!.getRow(2).getCell(2).value).toBe('111.444.777-35');
    expect(sheet!.getRow(2).getCell(4).value).toBe('Manual');
    expect(sheet!.getRow(2).getCell(7).value).toBe('Pendente');
    expect(sheet!.getRow(3).getCell(2).value).toBe('529.982.247-25');
    expect(sheet!.getRow(3).getCell(7).value).toBe('Pago');
    expect(sheet!.getRow(4).getCell(4).value).toBe('IA');
    expect(sheet!.getRow(4).getCell(5).value).toBe(
      '13 - 14 - 15 - 16 - 17 - 18',
    );
    expect(sheet!.getRow(5).getCell(1).value).toBe('Carla');
    expect(sheet!.getRow(5).getCell(2).value).toBe('390.533.447-05');
    expect(sheet!.getRow(5).getCell(4).value).toBe('Sem participação');
    expect(sheet!.getRow(5).getCell(7).value).toBe('Sem participação');
    expect(prisma.game.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          origin: { in: [GameOrigin.USER, GameOrigin.AI] },
          deletedAt: null,
        },
      }),
    );
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          role: Role.USER,
          participations: { none: {} },
        },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'GAMES_EXPORTED' }),
    );
  });
});
