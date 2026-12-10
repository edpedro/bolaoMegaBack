import { Injectable } from '@nestjs/common';
import { GameOrigin, PaymentStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminDashboardQueryDto } from './dto/admin-dashboard-query.dto';
import { ResultLabel, getResultLabel } from '../common/utils/result.util';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface LastContestView {
  contestNumber: number;
  drawDate: Date;
  numbers: number[];
  prizeEstimated: string;
  checkedGames: number;
  gamesWithHits: number;
  quina: number;
  sena: number;
}

export interface DashboardGameView {
  id: string;
  participationId: string;
  targetContestNumber: number;
  origin: GameOrigin;
  numbers: number[];
  paymentStatus: PaymentStatus;
  createdAt: Date;
  hits: number | null;
  hitNumbers: number[];
  resultLabel: ResultLabel | null;
}

export interface MyDashboardView {
  totalParticipants: number;
  totalCombinations: number;
  myGamesCount: number;
  awaitingPayment: number;
  confirmedGames: number;
  prizePerParticipant: number;
  paidParticipantsCount: number;
  lastContest: LastContestView | null;
  games: DashboardGameView[];
  canCreateManualGame: boolean;
  aiGameGenerated: boolean;
  pendingManualGameParticipationId: string | null;
}

export interface ContestStats {
  checkedGames: number;
  gamesWithHits: number;
  quina: number;
  sena: number;
}

export interface DashboardPeriodPoint {
  date: string;
  count: number;
}

export interface NumberDistributionItem {
  number: number;
  count: number;
  percentage: number;
}

export interface AdminDashboardView {
  generatedAt: Date;
  totalParticipants: number;
  totalParticipations: number;
  pendingParticipations: number;
  paidParticipations: number;
  cancelledParticipations: number;
  pendingAmountCents: number;
  collectedAmountCents: number;
  manualGames: number;
  aiGames: number;
  lastContest: LastContestView | null;
  participationsByPeriod: DashboardPeriodPoint[];
  paymentsByStatus: Record<PaymentStatus, number>;
  gamesByOrigin: Record<GameOrigin, number>;
  numberDistribution: NumberDistributionItem[];
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyDashboard(userId: string): Promise<MyDashboardView> {
    const [
      totalParticipants,
      totalCombinations,
      myGamesCount,
      awaitingPayment,
      confirmedGames,
      paidParticipantsCount,
      lastContest,
      user,
      games,
      pendingManualGame,
    ] = await this.prisma.$transaction([
      this.prisma.user.count({
        where: {
          role: Role.USER,
          isActive: true,
          participations: {
            some: { cancelledAt: null },
          },
        },
      }),
      this.prisma.game.count({
        where: { deletedAt: null },
      }),
      this.prisma.game.count({
        where: {
          userId,
          deletedAt: null,
          participation: { is: { cancelledAt: null } },
        },
      }),
      this.prisma.participation.count({
        where: {
          userId,
          paymentStatus: PaymentStatus.PENDING,
          cancelledAt: null,
        },
      }),
      this.prisma.game.count({
        where: {
          userId,
          deletedAt: null,
          participation: {
            is: {
              paymentStatus: PaymentStatus.PAID,
              cancelledAt: null,
            },
          },
        },
      }),
      this.prisma.user.count({
        where: {
          role: Role.USER,
          isActive: true,
          participations: {
            some: {
              paymentStatus: PaymentStatus.PAID,
              cancelledAt: null,
            },
          },
        },
      }),
      this.prisma.megaSenaContest.findFirst({
        where: { status: 'FINALIZADO' },
        orderBy: { contestNumber: 'desc' },
        select: {
          id: true,
          contestNumber: true,
          drawDate: true,
          numbers: true,
          prizeEstimated: true,
          results: {
            where: {
              game: {
                userId,
                deletedAt: null,
              },
            },
            select: {
              gameId: true,
              hits: true,
              hitNumbers: true,
            },
          },
        },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { manualGameCreatedAt: true, aiGameGeneratedAt: true },
      }),
      this.prisma.game.findMany({
        where: {
          userId,
          deletedAt: null,
          participation: { is: { cancelledAt: null } },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          participationId: true,
          origin: true,
          numbers: true,
          createdAt: true,
          participation: {
            select: {
              paymentStatus: true,
              targetContestNumber: true,
            },
          },
        },
      }),
      this.prisma.game.findFirst({
        where: {
          userId,
          origin: GameOrigin.AI,
          deletedAt: null,
          participation: {
            is: {
              cancelledAt: null,
              games: {
                none: {
                  origin: GameOrigin.USER,
                  deletedAt: null,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
        select: { participationId: true },
      }),
    ]);

    const lastContestStats = lastContest
      ? await this.getContestStats(lastContest.id)
      : null;

    const lastContestView = lastContest
      ? {
          contestNumber: lastContest.contestNumber,
          drawDate: lastContest.drawDate,
          numbers: lastContest.numbers,
          prizeEstimated: lastContest.prizeEstimated.toString(),
          checkedGames: lastContestStats?.checkedGames ?? 0,
          gamesWithHits: lastContestStats?.gamesWithHits ?? 0,
          quina: lastContestStats?.quina ?? 0,
          sena: lastContestStats?.sena ?? 0,
        }
      : null;

    const resultsByGameId = new Map(
      lastContest?.results.map((r) => [r.gameId, r]) ?? [],
    );
    const hasActiveManualGame = games.some(
      (game) => game.origin === GameOrigin.USER,
    );

    return {
      totalParticipants,
      totalCombinations,
      myGamesCount,
      awaitingPayment,
      confirmedGames,
      prizePerParticipant:
        paidParticipantsCount > 0
          ? Math.floor(1_000_000_000 / paidParticipantsCount)
          : 0,
      paidParticipantsCount,
      lastContest: lastContestView,
      games: games.map((game) => {
        const result = resultsByGameId.get(game.id);
        return {
          id: game.id,
          participationId: game.participationId,
          targetContestNumber: game.participation.targetContestNumber,
          origin: game.origin,
          numbers: game.numbers,
          paymentStatus: game.participation.paymentStatus,
          createdAt: game.createdAt,
          hits: result?.hits ?? null,
          hitNumbers: result?.hitNumbers ?? [],
          resultLabel: result
            ? getResultLabel(result.hits)
            : null,
        };
      }),
      canCreateManualGame: !user?.manualGameCreatedAt,
      aiGameGenerated: Boolean(user?.aiGameGeneratedAt),
      pendingManualGameParticipationId:
        !user?.manualGameCreatedAt && !hasActiveManualGame && pendingManualGame
          ? pendingManualGame.participationId
          : null,
    };
  }

  async getAdminDashboard(
    query: AdminDashboardQueryDto,
  ): Promise<AdminDashboardView> {
    const days = query.days ?? 30;
    const since = new Date(
      startOfUtcDay(new Date()).getTime() - (days - 1) * DAY_MS,
    );

    const [
      totalParticipants,
      totalParticipations,
      pendingParticipations,
      paidParticipations,
      cancelledParticipations,
      pendingAmount,
      collectedAmount,
      manualGames,
      aiGames,
      lastContest,
      games,
      participationDates,
    ] = await this.prisma.$transaction([
      this.prisma.user.count({
        where: { role: Role.USER, isActive: true },
      }),
      this.prisma.participation.count(),
      this.prisma.participation.count({
        where: { paymentStatus: PaymentStatus.PENDING },
      }),
      this.prisma.participation.count({
        where: { paymentStatus: PaymentStatus.PAID },
      }),
      this.prisma.participation.count({
        where: { paymentStatus: PaymentStatus.CANCELLED },
      }),
      this.prisma.participation.aggregate({
        where: { paymentStatus: PaymentStatus.PENDING },
        _sum: { amountCents: true },
      }),
      this.prisma.participation.aggregate({
        where: { paymentStatus: PaymentStatus.PAID },
        _sum: { amountCents: true },
      }),
      this.prisma.game.count({
        where: { origin: GameOrigin.USER, deletedAt: null },
      }),
      this.prisma.game.count({
        where: { origin: GameOrigin.AI, deletedAt: null },
      }),
      this.prisma.megaSenaContest.findFirst({
        where: { status: 'FINALIZADO' },
        orderBy: { contestNumber: 'desc' },
        select: {
          id: true,
          contestNumber: true,
          drawDate: true,
          numbers: true,
          prizeEstimated: true,
          _count: {
            select: { results: true },
          },
        },
      }),
      this.prisma.game.findMany({
        where: {
          deletedAt: null,
          participation: { is: { cancelledAt: null } },
        },
        select: { numbers: true },
      }),
      this.prisma.participation.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
    ]);

    const lastContestStats = lastContest
      ? await this.getContestStats(lastContest.id)
      : null;

    return {
      generatedAt: new Date(),
      totalParticipants,
      totalParticipations,
      pendingParticipations,
      paidParticipations,
      cancelledParticipations,
      pendingAmountCents: pendingAmount._sum.amountCents ?? 0,
      collectedAmountCents: collectedAmount._sum.amountCents ?? 0,
      manualGames,
      aiGames,
      lastContest: lastContest
        ? {
            contestNumber: lastContest.contestNumber,
            drawDate: lastContest.drawDate,
            numbers: lastContest.numbers,
            prizeEstimated: lastContest.prizeEstimated.toString(),
            checkedGames: lastContestStats?.checkedGames ?? 0,
            gamesWithHits: lastContestStats?.gamesWithHits ?? 0,
            quina: lastContestStats?.quina ?? 0,
            sena: lastContestStats?.sena ?? 0,
          }
        : null,
      participationsByPeriod: this.buildPeriod(
        days,
        participationDates.map((item) => item.createdAt),
      ),
      paymentsByStatus: {
        [PaymentStatus.PENDING]: pendingParticipations,
        [PaymentStatus.PAID]: paidParticipations,
        [PaymentStatus.CANCELLED]: cancelledParticipations,
      },
      gamesByOrigin: {
        [GameOrigin.USER]: manualGames,
        [GameOrigin.AI]: aiGames,
      },
      numberDistribution: this.buildNumberDistribution(games),
    };
  }

  private async getContestStats(contestId: string): Promise<ContestStats> {
    const [checkedGames, gamesWithHits, quina, sena] =
      await this.prisma.$transaction([
        this.prisma.gameResult.count({
          where: { contestId, game: { deletedAt: null } },
        }),
        this.prisma.gameResult.count({
          where: { contestId, hits: { gt: 0 }, game: { deletedAt: null } },
        }),
        this.prisma.gameResult.count({
          where: { contestId, hits: 5, game: { deletedAt: null } },
        }),
        this.prisma.gameResult.count({
          where: { contestId, hits: 6, game: { deletedAt: null } },
        }),
      ]);

    return { checkedGames, gamesWithHits, quina, sena };
  }

  private buildPeriod(
    days: number,
    dates: readonly Date[],
  ): DashboardPeriodPoint[] {
    const today = startOfUtcDay(new Date());
    const start = new Date(today.getTime() - (days - 1) * DAY_MS);
    const counts = new Map<string, number>();

    for (let index = 0; index < days; index += 1) {
      const date = new Date(start.getTime() + index * DAY_MS);
      counts.set(formatUtcDate(date), 0);
    }

    for (const date of dates) {
      const key = formatUtcDate(date);
      const current = counts.get(key);
      if (current !== undefined) {
        counts.set(key, current + 1);
      }
    }

    return [...counts.entries()].map(([date, count]) => ({ date, count }));
  }

  private buildNumberDistribution(
    games: ReadonlyArray<{ numbers: number[] }>,
  ): NumberDistributionItem[] {
    const counts = new Map<number, number>();
    for (let number = 1; number <= 60; number += 1) {
      counts.set(number, 0);
    }

    let total = 0;
    for (const game of games) {
      for (const number of game.numbers) {
        const current = counts.get(number);
        if (current !== undefined) {
          counts.set(number, current + 1);
          total += 1;
        }
      }
    }

    return [...counts.entries()].map(([number, count]) => ({
      number,
      count,
      percentage: total === 0 ? 0 : round((count / total) * 100),
    }));
  }
}
