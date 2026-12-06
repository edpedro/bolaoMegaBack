import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ContestStatus, PaymentStatus, Prisma } from '@prisma/client';
import {
  buildPaginationMeta,
} from '../common/pagination';
import { getResultLabel } from '../common/utils/result.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  ContestResultSortOption,
  ListContestResultsQueryDto,
} from './dto/list-contest-results-query.dto';
import {
  CONTEST_INCLUDE,
  toContestView,
} from './mega-sena.mapper';
import {
  ContestCheckResult,
  ContestResultView,
  ContestResultsView,
  ResultsSummary,
} from './mega-sena.types';

const RESULT_INCLUDE = {
  game: {
    select: {
      id: true,
      participationId: true,
      numbers: true,
      normalizedCombination: true,
      origin: true,
      participation: {
        select: { user: { select: { id: true, name: true } } },
      },
    },
  },
} satisfies Prisma.GameResultInclude;

type ResultRecord = Prisma.GameResultGetPayload<{
  include: typeof RESULT_INCLUDE;
}>;

const HITS_RANGE = [0, 1, 2, 3, 4, 5, 6] as const;

@Injectable()
export class MegaSenaResultsService {
  constructor(private readonly prisma: PrismaService) {}

  async checkContest(contestId: string): Promise<ContestCheckResult> {
    const contest = await this.prisma.megaSenaContest.findUnique({
      where: { id: contestId },
      include: CONTEST_INCLUDE,
    });

    if (!contest) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado',
      });
    }

    if (contest.status !== ContestStatus.FINALIZADO) {
      throw new BadRequestException({
        code: 'CONTEST_NOT_FINALIZED',
        message: 'Só é possível conferir concursos com status FINALIZADO',
      });
    }

    // A conferência considera todos os jogos válidos do bolão, e não apenas os
    // que foram criados para este concurso. Assim, mesmo que o concurso atual
    // tenha sido alterado depois da criação das participações, ao finalizar o
    // resultado os jogos já existentes são comparados com as dezenas sorteadas.
    const games = await this.prisma.game.findMany({
      where: {
        deletedAt: null,
        participation: {
          is: {
            paymentStatus: PaymentStatus.PAID,
            cancelledAt: null,
          },
        },
      },
      select: { id: true, numbers: true },
    });

    const drawn = new Set(contest.numbers);
    const checkedAt = new Date();
    const byHits = this.emptyByHits();

    const rows = games.map((game) => {
      const hitNumbers = game.numbers
        .filter((number) => drawn.has(number))
        .sort((a, b) => a - b);
      const hits = hitNumbers.length;
      byHits[hits] += 1;

      return {
        gameId: game.id,
        contestId: contest.id,
        hits,
        hitNumbers,
        checkedAt,
      };
    });

    if (rows.length > 0) {
      await this.prisma.$transaction(
        async (tx) => {
          for (const row of rows) {
            await tx.gameResult.upsert({
              where: {
                gameId_contestId: {
                  gameId: row.gameId,
                  contestId: row.contestId,
                },
              },
              create: row,
              update: {
                hits: row.hits,
                hitNumbers: row.hitNumbers,
                checkedAt: row.checkedAt,
              },
            });
          }
        },
        { timeout: 30000 },
      );
    }

    return {
      contest: toContestView(contest),
      checkedGames: rows.length,
      resultsSummary: this.buildSummary(byHits),
    };
  }

  async listResults(
    contestId: string,
    query: ListContestResultsQueryDto,
  ): Promise<ContestResultsView> {
    const contest = await this.prisma.megaSenaContest.findUnique({
      where: { id: contestId },
      include: CONTEST_INCLUDE,
    });

    if (!contest) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado',
      });
    }

    if (contest.status !== ContestStatus.FINALIZADO) {
      throw new BadRequestException({
        code: 'CONTEST_NOT_FINALIZED',
        message:
          'Somente concursos FINALIZADOS possuem conferencia de jogos',
      });
    }

    const where: Prisma.GameResultWhereInput = { contestId };

    if (query.hits !== undefined) {
      where.hits = query.hits;
    }

    const gameWhere: Prisma.GameWhereInput = { deletedAt: null };
    if (query.origin) {
      gameWhere.origin = query.origin;
    }
    if (query.participantId) {
      gameWhere.participation = {
        is: { userId: query.participantId },
      };
    }
    where.game = { is: gameWhere };

    const skip = (query.page - 1) * query.pageSize;

    const [total, results, hitRows] = await this.prisma.$transaction([
      this.prisma.gameResult.count({ where }),
      this.prisma.gameResult.findMany({
        where,
        orderBy: this.orderBy(query.sort),
        skip,
        take: query.pageSize,
        include: RESULT_INCLUDE,
      }),
      this.prisma.gameResult.findMany({
        where: {
          contestId,
          game: { is: { deletedAt: null } },
        },
        select: { hits: true },
      }),
    ]);

    const byHits = this.emptyByHits();
    for (const row of hitRows) {
      byHits[row.hits] += 1;
    }

    return {
      contest: toContestView(contest),
      summary: this.buildSummary(byHits),
      data: results.map((result) => this.toResultView(result)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  private toResultView(result: ResultRecord): ContestResultView {
    return {
      gameId: result.game.id,
      participationId: result.game.participationId,
      participant: result.game.participation.user,
      origin: result.game.origin,
      numbers: result.game.numbers,
      normalizedCombination: result.game.normalizedCombination,
      hits: result.hits,
      hitNumbers: result.hitNumbers,
      resultLabel: getResultLabel(result.hits),
      checkedAt: result.checkedAt,
    };
  }

  private emptyByHits(): Record<string, number> {
    const byHits: Record<string, number> = {};
    for (const hits of HITS_RANGE) {
      byHits[String(hits)] = 0;
    }
    return byHits;
  }

  private buildSummary(byHits: Record<string, number>): ResultsSummary {
    const checkedGames = Object.values(byHits).reduce(
      (total, count) => total + count,
      0,
    );

    return {
      checkedGames,
      byHits,
      quadra: byHits['4'] ?? 0,
      quina: byHits['5'] ?? 0,
      sena: byHits['6'] ?? 0,
    };
  }

  private orderBy(
    sort: ContestResultSortOption,
  ): Prisma.GameResultOrderByWithRelationInput[] {
    switch (sort) {
      case 'hits:asc':
        return [{ hits: 'asc' }, { checkedAt: 'desc' }];
      case 'checkedAt:asc':
        return [{ checkedAt: 'asc' }];
      case 'checkedAt:desc':
        return [{ checkedAt: 'desc' }];
      case 'hits:desc':
      default:
        return [{ hits: 'desc' }, { checkedAt: 'desc' }];
    }
  }
}
