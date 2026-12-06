import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AiGenerationStatus,
  ContestStatus,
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
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../common/pagination';
import { getResultLabel, ResultLabel } from '../common/utils/result.util';
import { PrismaService } from '../prisma/prisma.service';
import { ListGamesQueryDto, GameSortOption } from './dto/list-games-query.dto';
import { ListMyGamesQueryDto } from './dto/list-my-games-query.dto';

const RESULT_SELECT = {
  contestId: true,
  hits: true,
  hitNumbers: true,
  checkedAt: true,
  contest: { select: { contestNumber: true, status: true } },
} satisfies Prisma.GameResultSelect;

const GAME_INCLUDE = {
  participation: {
    select: {
      id: true,
      userId: true,
      targetContestNumber: true,
      amountCents: true,
      paymentStatus: true,
      aiGenerationStatus: true,
      paidAt: true,
      cancelledAt: true,
      user: { select: { id: true, name: true } },
      games: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          numbers: true,
          normalizedCombination: true,
          origin: true,
          algorithmVersion: true,
          createdAt: true,
        },
      },
    },
  },
  results: {
    where: { contest: { status: ContestStatus.FINALIZADO } },
    select: RESULT_SELECT,
  },
} satisfies Prisma.GameInclude;

type GameRecord = Prisma.GameGetPayload<{ include: typeof GAME_INCLUDE }>;
type ResultRecord = Prisma.GameResultGetPayload<{
  select: typeof RESULT_SELECT;
}>;
type SiblingGame = GameRecord['participation']['games'][number];

export interface GameResultView {
  contestId: string;
  contestNumber: number;
  hits: number;
  hitNumbers: number[];
  checkedAt: Date;
  resultLabel: ResultLabel;
}

export interface GameCombinationView {
  id: string;
  numbers: number[];
  normalizedCombination: string;
  origin: GameOrigin;
  algorithmVersion: string | null;
}

export interface DeletedGameView {
  gameId: string;
  deletedAt: Date | null;
  alreadyDeleted: boolean;
}

export interface GameView {
  id: string;
  participationId: string;
  targetContestNumber: number;
  origin: GameOrigin;
  numbers: number[];
  normalizedCombination: string;
  algorithmVersion: string | null;
  createdAt: Date;
  paymentStatus: PaymentStatus;
  aiGenerationStatus: AiGenerationStatus;
  participant: { id: string; name: string };
  manualGame: GameCombinationView | null;
  aiGame: GameCombinationView | null;
  hits: number | null;
  hitNumbers: number[];
  resultLabel: ResultLabel;
  result: GameResultView | null;
}

@Injectable()
export class GamesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listMine(
    userId: string,
    query: ListMyGamesQueryDto,
  ): Promise<PaginatedResult<GameView>> {
    const where: Prisma.GameWhereInput = { userId, deletedAt: null };

    if (query.origin) {
      where.origin = query.origin;
    }
    if (query.contestNumber) {
      where.participation = {
        is: { targetContestNumber: query.contestNumber },
      };
    }

    const skip = (query.page - 1) * query.pageSize;

    const [total, games] = await this.prisma.$transaction([
      this.prisma.game.count({ where }),
      this.prisma.game.findMany({
        where,
        orderBy: this.orderBy(query.sort),
        skip,
        take: query.pageSize,
        include: GAME_INCLUDE,
      }),
    ]);

    return {
      data: games.map((game) => this.toGameView(game)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async listAll(
    query: ListGamesQueryDto,
  ): Promise<PaginatedResult<GameView>> {
    if (
      query.paymentStatus &&
      query.paymentStatus !== PaymentStatus.PAID
    ) {
      return {
        data: [],
        meta: buildPaginationMeta(query.page, query.pageSize, 0),
      };
    }

    const participationWhere: Prisma.ParticipationWhereInput = {
      paymentStatus: PaymentStatus.PAID,
      cancelledAt: null,
    };

    if (query.participantId) {
      participationWhere.userId = query.participantId;
    }
    if (query.contestNumber) {
      participationWhere.targetContestNumber = query.contestNumber;
    }
    if (query.search?.trim()) {
      participationWhere.user = {
        name: { contains: query.search.trim(), mode: 'insensitive' },
      };
    }

    const where: Prisma.GameWhereInput = {
      participation: { is: participationWhere },
      deletedAt: null,
    };

    if (query.origin) {
      where.origin = query.origin;
    }
    if (query.hits !== undefined) {
      where.results = {
        some: {
          hits: query.hits,
          contest: {
            status: ContestStatus.FINALIZADO,
            ...(query.contestNumber
              ? { contestNumber: query.contestNumber }
              : {}),
          },
        },
      };
    }

    const skip = (query.page - 1) * query.pageSize;

    const [total, games] = await this.prisma.$transaction([
      this.prisma.game.count({ where }),
      this.prisma.game.findMany({
        where,
        orderBy: this.orderBy(query.sort),
        skip,
        take: query.pageSize,
        include: GAME_INCLUDE,
      }),
    ]);

    return {
      data: games.map((game) => this.toGameView(game)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async findOne(
    user: AuthenticatedUser,
    id: string,
  ): Promise<GameView> {
    const game = await this.prisma.game.findFirst({
      where: { id, deletedAt: null },
      include: GAME_INCLUDE,
    });

    if (!game) {
      throw new NotFoundException({
        code: 'GAME_NOT_FOUND',
        message: 'Jogo nao encontrado',
      });
    }

    const isOwner = game.userId === user.id;
    const isAdmin = user.role === Role.ADMIN;
    const isValid =
      game.participation.paymentStatus === PaymentStatus.PAID &&
      game.participation.cancelledAt === null;

    if (!isValid && !isOwner && !isAdmin) {
      throw new NotFoundException({
        code: 'GAME_NOT_FOUND',
        message: 'Jogo nao encontrado',
      });
    }

    return this.toGameView(game);
  }

  async remove(
    user: AuthenticatedUser,
    id: string,
    meta: RequestMeta,
  ): Promise<DeletedGameView> {
    const game = await this.prisma.game.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        origin: true,
        deletedAt: true,
        participation: {
          select: { paymentStatus: true },
        },
      },
    });

    const isOwner = game?.userId === user.id;
    const isAdmin = user.role === Role.ADMIN;

    if (!game || (!isOwner && !isAdmin)) {
      throw new NotFoundException({
        code: 'GAME_NOT_FOUND',
        message: 'Jogo nao encontrado',
      });
    }

    if (game.deletedAt !== null) {
      return {
        gameId: game.id,
        deletedAt: game.deletedAt,
        alreadyDeleted: true,
      };
    }

    if (game.origin === GameOrigin.AI) {
      throw new ConflictException({
        code: 'AI_GAME_CANNOT_BE_DELETED',
        message: 'O jogo gerado pela IA nao pode ser excluido',
      });
    }

    if (game.participation.paymentStatus === PaymentStatus.PAID) {
      throw new ConflictException({
        code: 'PAID_GAME_CANNOT_BE_DELETED',
        message: 'Jogos com pagamento confirmado nao podem ser excluidos',
      });
    }

    const deletedAt = new Date();
    const update = await this.prisma.game.updateMany({
      where: { id, deletedAt: null, origin: GameOrigin.USER },
      data: { deletedAt },
    });

    if (update.count === 0) {
      const current = await this.prisma.game.findUnique({
        where: { id },
        select: { deletedAt: true },
      });

      return {
        gameId: id,
        deletedAt: current?.deletedAt ?? deletedAt,
        alreadyDeleted: true,
      };
    }

    await this.audit.log({
      userId: user.id,
      action: 'GAME_DELETED',
      entity: 'Game',
      entityId: id,
      metadata: {
        origin: game.origin,
        paymentStatus: game.participation.paymentStatus,
      },
      ...meta,
    });

    return { gameId: id, deletedAt, alreadyDeleted: false };
  }

  private toGameView(game: GameRecord): GameView {
    const participation = game.participation;
    const finalResults = game.results.filter(
      (item) => item.contest.status === ContestStatus.FINALIZADO,
    );
    const targetResult =
      finalResults.find(
        (item) =>
          item.contest.contestNumber === participation.targetContestNumber,
      ) ?? null;
    const latestResult = finalResults.reduce<ResultRecord | null>(
      (latest, item) =>
        !latest || item.contest.contestNumber > latest.contest.contestNumber
          ? item
          : latest,
      null,
    );
    const result = targetResult ?? latestResult;

    return {
      id: game.id,
      participationId: game.participationId,
      targetContestNumber: participation.targetContestNumber,
      origin: game.origin,
      numbers: game.numbers,
      normalizedCombination: game.normalizedCombination,
      algorithmVersion: game.algorithmVersion,
      createdAt: game.createdAt,
      paymentStatus: participation.paymentStatus,
      aiGenerationStatus: participation.aiGenerationStatus,
      participant: participation.user,
      manualGame: this.toCombinationView(
        participation.games.find((item) => item.origin === GameOrigin.USER) ??
          null,
      ),
      aiGame: this.toCombinationView(
        participation.games.find((item) => item.origin === GameOrigin.AI) ??
          null,
      ),
      hits: result?.hits ?? null,
      hitNumbers: result?.hitNumbers ?? [],
      resultLabel: result ? getResultLabel(result.hits) : null,
      result: result ? this.toResultView(result) : null,
    };
  }

  private toCombinationView(
    game: SiblingGame | null,
  ): GameCombinationView | null {
    if (!game) return null;

    return {
      id: game.id,
      numbers: game.numbers,
      normalizedCombination: game.normalizedCombination,
      origin: game.origin,
      algorithmVersion: game.algorithmVersion,
    };
  }

  private toResultView(result: ResultRecord): GameResultView {
    return {
      contestId: result.contestId,
      contestNumber: result.contest.contestNumber,
      hits: result.hits,
      hitNumbers: result.hitNumbers,
      checkedAt: result.checkedAt,
      resultLabel: getResultLabel(result.hits),
    };
  }

  private orderBy(
    sort: GameSortOption,
  ): Prisma.GameOrderByWithRelationInput {
    return { createdAt: sort === 'createdAt:asc' ? 'asc' : 'desc' };
  }
}
