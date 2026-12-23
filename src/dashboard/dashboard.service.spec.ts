import { GameOrigin, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DashboardService } from './dashboard.service';

const NOW = new Date('2026-12-05T12:00:00.000Z');
const LAST_CONTEST = {
  id: 'contest-1',
  contestNumber: 2950,
  drawDate: new Date('2026-12-05T00:00:00.000Z'),
  numbers: [5, 14, 25, 31, 45, 59],
  prizeEstimated: '100000000000',
  _count: { results: 2 },
};

describe('DashboardService', () => {
  let prisma: {
    user: { count: jest.Mock; findUnique: jest.Mock };
    game: { count: jest.Mock; findMany: jest.Mock; findFirst: jest.Mock };
    participation: {
      count: jest.Mock;
      aggregate: jest.Mock;
      findMany: jest.Mock;
    };
    megaSenaContest: { findFirst: jest.Mock };
    gameResult: { count: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: DashboardService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);

    prisma = {
      user: {
        count: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({
          manualGameCreatedAt: null,
          aiGameGeneratedAt: null,
        }),
      },
      game: { count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
      participation: {
        count: jest.fn(),
        aggregate: jest.fn(),
        findMany: jest.fn(),
      },
      megaSenaContest: { findFirst: jest.fn() },
      gameResult: { count: jest.fn() },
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

    service = new DashboardService(prisma as unknown as PrismaService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('retorna indicadores do participante e ultimo concurso', async () => {
    prisma.user.count
      .mockResolvedValueOnce(42)
      .mockResolvedValueOnce(10);
    prisma.game.count
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2);
    prisma.game.findMany.mockResolvedValue([]);
    prisma.game.findFirst.mockResolvedValue(null);
    prisma.participation.count.mockResolvedValue(1);
    prisma.gameResult.count
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    prisma.megaSenaContest.findFirst.mockResolvedValue({
      ...LAST_CONTEST,
      results: [],
    });

    const result = await service.getMyDashboard('user-1');

    expect(prisma.user.count).toHaveBeenNthCalledWith(1, {
      where: {
        role: 'USER',
        isActive: true,
        participations: { some: { cancelledAt: null } },
      },
    });
    expect(prisma.game.count).toHaveBeenNthCalledWith(1, {
      where: { deletedAt: null },
    });
    expect(prisma.game.count).toHaveBeenNthCalledWith(2, {
      where: {
        userId: 'user-1',
        deletedAt: null,
        participation: { is: { cancelledAt: null } },
      },
    });
    expect(prisma.participation.count).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        paymentStatus: PaymentStatus.PENDING,
        cancelledAt: null,
      },
    });
    expect(prisma.game.count).toHaveBeenNthCalledWith(3, {
      where: {
        userId: 'user-1',
        deletedAt: null,
        participation: {
          is: { paymentStatus: PaymentStatus.PAID, cancelledAt: null },
        },
      },
    });
    expect(result).toEqual({
      totalParticipants: 42,
      totalCombinations: 7,
      myGamesCount: 3,
      awaitingPayment: 1,
      confirmedGames: 2,
      prizePerParticipant: 100_000_000,
      paidParticipantsCount: 10,
      lastContest: {
        contestNumber: 2950,
        drawDate: LAST_CONTEST.drawDate,
        numbers: [5, 14, 25, 31, 45, 59],
        prizeEstimated: '100000000000',
        checkedGames: 5,
        gamesWithHits: 2,
        quina: 1,
        sena: 1,
      },
      games: [],
      canCreateManualGame: true,
      aiGameGenerated: false,
      pendingManualGameParticipationId: null,
    });
  });

  it('sinaliza restauracao do manual apenas quando o usuario so tem o jogo da IA', async () => {
    prisma.user.findUnique.mockResolvedValue({
      manualGameCreatedAt: null,
      aiGameGeneratedAt: NOW,
    });
    prisma.game.findMany.mockResolvedValue([]);
    prisma.game.findFirst.mockResolvedValue({
      participationId: 'participation-1',
    });

    const result = await service.getMyDashboard('user-1');

    expect(prisma.game.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          origin: GameOrigin.AI,
          participation: {
            is: {
              cancelledAt: null,
              games: {
                none: { origin: GameOrigin.USER, deletedAt: null },
              },
            },
          },
        }),
      }),
    );
    expect(result.pendingManualGameParticipationId).toBe('participation-1');
  });

  it('nao sinaliza restauracao para usuario que ja criou o jogo manual', async () => {
    prisma.user.findUnique.mockResolvedValue({
      manualGameCreatedAt: NOW,
      aiGameGeneratedAt: NOW,
    });
    prisma.game.findMany.mockResolvedValue([]);
    prisma.game.findFirst.mockResolvedValue({
      participationId: 'participation-1',
    });

    const result = await service.getMyDashboard('user-1');

    expect(result.canCreateManualGame).toBe(false);
    expect(result.pendingManualGameParticipationId).toBeNull();
  });

  it('nao sinaliza restauracao quando existe jogo manual ativo', async () => {
    prisma.user.findUnique.mockResolvedValue({
      manualGameCreatedAt: null,
      aiGameGeneratedAt: NOW,
    });
    prisma.game.findMany.mockResolvedValue([
      {
        id: 'game-manual',
        participationId: 'participation-1',
        origin: GameOrigin.USER,
        numbers: [1, 2, 3, 4, 5, 6],
        createdAt: NOW,
        participation: {
          paymentStatus: PaymentStatus.PENDING,
          targetContestNumber: 2950,
        },
      },
    ]);
    prisma.game.findFirst.mockResolvedValue({
      participationId: 'participation-1',
    });

    const result = await service.getMyDashboard('user-1');

    expect(result.pendingManualGameParticipationId).toBeNull();
  });

  it('retorna indicadores administrativos e series para graficos', async () => {
    prisma.user.count.mockResolvedValue(10);
    prisma.participation.count
      .mockResolvedValueOnce(6)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1);
    prisma.participation.aggregate
      .mockResolvedValueOnce({ _sum: { amountCents: 2400 } })
      .mockResolvedValueOnce({ _sum: { amountCents: 3600 } });
    prisma.game.count
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(2);
    prisma.gameResult.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);
    prisma.megaSenaContest.findFirst.mockResolvedValue({
      ...LAST_CONTEST,
      results: [],
    });
    prisma.game.findMany.mockResolvedValue([
      { numbers: [1, 2, 3, 4, 5, 6] },
      { numbers: [1, 2, 7, 8, 9, 10] },
    ]);
    prisma.participation.findMany.mockResolvedValue([
      { createdAt: new Date('2026-12-01T10:00:00.000Z') },
      { createdAt: new Date('2026-12-01T18:00:00.000Z') },
      { createdAt: new Date('2026-12-05T09:00:00.000Z') },
    ]);

    const result = await service.getAdminDashboard({ days: 7 });

    expect(result.totalParticipants).toBe(10);
    expect(result.totalParticipations).toBe(6);
    expect(result.pendingParticipations).toBe(2);
    expect(result.paidParticipations).toBe(3);
    expect(result.cancelledParticipations).toBe(1);
    expect(result.pendingAmountCents).toBe(2400);
    expect(result.collectedAmountCents).toBe(3600);
    expect(result.manualGames).toBe(5);
    expect(result.aiGames).toBe(2);
    expect(result.lastContest).toEqual({
      contestNumber: 2950,
      drawDate: LAST_CONTEST.drawDate,
      numbers: [5, 14, 25, 31, 45, 59],
      prizeEstimated: '100000000000',
      checkedGames: 2,
      gamesWithHits: 1,
      quina: 1,
      sena: 0,
    });
    expect(result.paymentsByStatus).toEqual({
      [PaymentStatus.PENDING]: 2,
      [PaymentStatus.PAID]: 3,
      [PaymentStatus.CANCELLED]: 1,
    });
    expect(result.gamesByOrigin).toEqual({
      [GameOrigin.USER]: 5,
      [GameOrigin.AI]: 2,
    });
    expect(result.generatedAt).toEqual(NOW);

    expect(result.participationsByPeriod).toHaveLength(7);
    expect(result.participationsByPeriod[0].date).toBe('2026-11-29');
    expect(result.participationsByPeriod[6]).toEqual({
      date: '2026-12-05',
      count: 1,
    });
    expect(
      result.participationsByPeriod.find(
        (point) => point.date === '2026-12-01',
      )?.count,
    ).toBe(2);

    expect(result.numberDistribution).toHaveLength(60);
    expect(result.numberDistribution[0]).toEqual({
      number: 1,
      count: 2,
      percentage: 16.67,
    });
    expect(result.numberDistribution[59]).toEqual({
      number: 60,
      count: 0,
      percentage: 0,
    });
  });
});
