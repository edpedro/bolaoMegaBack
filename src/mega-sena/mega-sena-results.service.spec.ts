import { BadRequestException, NotFoundException } from '@nestjs/common';
import { GameOrigin } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MegaSenaResultsService } from './mega-sena-results.service';

const NOW = new Date('2026-12-05T12:00:00.000Z');

const CONTEST = {
  id: 'contest-1',
  contestNumber: 2950,
  drawDate: new Date('2026-12-05T00:00:00.000Z'),
  numbers: [1, 2, 3, 4, 5, 6],
  status: 'FINALIZADO',
  prizeEstimated: '100000000000',
  createdAt: NOW,
  updatedAt: NOW,
  _count: { results: 2 },
};

describe('MegaSenaResultsService', () => {
  let prisma: {
    megaSenaContest: { findUnique: jest.Mock };
    game: { findMany: jest.Mock };
    gameResult: {
      count: jest.Mock;
      findMany: jest.Mock;
      upsert: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let service: MegaSenaResultsService;

  beforeEach(() => {
    prisma = {
      megaSenaContest: { findUnique: jest.fn() },
      game: { findMany: jest.fn() },
      gameResult: {
        count: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (arg: unknown, _options?: unknown): Promise<unknown> => {
        if (typeof arg === 'function') {
          return (arg as (tx: unknown) => Promise<unknown>)(prisma);
        }
        return Promise.all(arg as Promise<unknown>[]);
      },
    );

    service = new MegaSenaResultsService(
      prisma as unknown as PrismaService,
    );
  });

  it('confere os jogos pagos e calcula acertos e resumo', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(CONTEST);
    prisma.game.findMany.mockResolvedValue([
      { id: 'game-1', numbers: [1, 2, 3, 4, 7, 8] },
      { id: 'game-2', numbers: [1, 2, 9, 10, 11, 12] },
      { id: 'game-3', numbers: [1, 2, 3, 4, 5, 6] },
    ]);

    const result = await service.checkContest('contest-1');

    expect(prisma.game.findMany).toHaveBeenCalledWith({
      where: {
        deletedAt: null,
        participation: {
          is: {
            paymentStatus: 'PAID',
            cancelledAt: null,
          },
        },
      },
      select: { id: true, numbers: true },
    });
    expect(prisma.gameResult.upsert).toHaveBeenCalledTimes(3);
    expect(prisma.gameResult.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          gameId_contestId: { gameId: 'game-1', contestId: 'contest-1' },
        },
        create: expect.objectContaining({
          hits: 4,
          hitNumbers: [1, 2, 3, 4],
        }),
      }),
    );

    expect(result.checkedGames).toBe(3);
    expect(result.resultsSummary).toMatchObject({
      checkedGames: 3,
      quadra: 1,
      quina: 0,
      sena: 1,
    });
    expect(result.resultsSummary.byHits['2']).toBe(1);
    expect(result.resultsSummary.byHits['4']).toBe(1);
    expect(result.resultsSummary.byHits['6']).toBe(1);
    expect(result.contest.resultsCount).toBe(2);
  });

  it('nao grava resultados quando nao ha jogos elegiveis', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(CONTEST);
    prisma.game.findMany.mockResolvedValue([]);

    const result = await service.checkContest('contest-1');

    expect(prisma.gameResult.upsert).not.toHaveBeenCalled();
    expect(result.checkedGames).toBe(0);
    expect(result.resultsSummary.checkedGames).toBe(0);
  });

  it('retorna 404 ao conferir concurso inexistente', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(null);

    await expect(service.checkContest('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lista resultados com filtros, paginacao e resumo do concurso', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(CONTEST);
    prisma.gameResult.count.mockResolvedValue(2);
    prisma.gameResult.findMany
      .mockResolvedValueOnce([
        {
          id: 'result-1',
          gameId: 'game-1',
          contestId: 'contest-1',
          hits: 6,
          hitNumbers: [1, 2, 3, 4, 5, 6],
          checkedAt: NOW,
          game: {
            id: 'game-1',
            participationId: 'participation-1',
            numbers: [1, 2, 3, 4, 5, 6],
            normalizedCombination: '01-02-03-04-05-06',
            origin: GameOrigin.USER,
            participation: { user: { id: 'user-1', name: 'Ana' } },
          },
        },
        {
          id: 'result-2',
          gameId: 'game-2',
          contestId: 'contest-1',
          hits: 4,
          hitNumbers: [1, 2, 3, 4],
          checkedAt: NOW,
          game: {
            id: 'game-2',
            participationId: 'participation-2',
            numbers: [1, 2, 3, 4, 7, 8],
            normalizedCombination: '01-02-03-04-07-08',
            origin: GameOrigin.AI,
            participation: { user: { id: 'user-2', name: 'Bia' } },
          },
        },
      ])
      .mockResolvedValueOnce([{ hits: 6 }, { hits: 4 }]);

    const result = await service.listResults('contest-1', {
      page: 1,
      pageSize: 20,
      participantId: 'user-1',
      origin: GameOrigin.USER,
      hits: 6,
      sort: 'hits:desc',
    });

    expect(prisma.gameResult.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          contestId: 'contest-1',
          hits: 6,
          game: {
            is: {
              deletedAt: null,
              origin: GameOrigin.USER,
              participation: { is: { userId: 'user-1' } },
            },
          },
        },
        orderBy: [{ hits: 'desc' }, { checkedAt: 'desc' }],
      }),
    );
    expect(result.meta).toEqual({
      page: 1,
      pageSize: 20,
      total: 2,
      totalPages: 1,
    });
    expect(result.summary).toMatchObject({
      checkedGames: 2,
      quadra: 1,
      quina: 0,
      sena: 1,
    });
    expect(result.data[0]).toMatchObject({
      gameId: 'game-1',
      participant: { id: 'user-1', name: 'Ana' },
      hits: 6,
      resultLabel: 'SENA',
    });
    expect(result.data[1].resultLabel).toBe('QUADRA');
  });

  it('retorna 404 ao listar resultados de concurso inexistente', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(null);

    await expect(
      service.listResults('missing', {
        page: 1,
        pageSize: 20,
        sort: 'hits:desc',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('bloqueia listagem de resultados de concurso nao finalizado', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue({
      ...CONTEST,
      status: 'ABERTO',
    });

    await expect(
      service.listResults('contest-1', {
        page: 1,
        pageSize: 20,
        sort: 'hits:desc',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.gameResult.findMany).not.toHaveBeenCalled();
  });
});
