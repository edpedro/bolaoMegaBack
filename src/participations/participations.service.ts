import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AiGenerationStatus,
  ContestStatus,
  GameOrigin,
  PaymentStatus,
  Prisma,
  Role,
} from '@prisma/client';
import {
  AiGenerationOutcome,
  AiGenerationService,
} from '../ai-generator/ai-generation.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../common/pagination';
import {
  isValidCombination,
  normalizeCombination,
  sortNumbers,
} from '../common/utils/combination.util';
import { isUniqueConstraintError } from '../common/utils/prisma-error.util';
import { getResultLabel, ResultLabel } from '../common/utils/result.util';
import { PrismaService } from '../prisma/prisma.service';
import { CreateParticipationDto } from './dto/create-participation.dto';
import { ListParticipationsQueryDto } from './dto/list-participations-query.dto';

const RESULT_SELECT = {
  contestId: true,
  hits: true,
  hitNumbers: true,
  checkedAt: true,
  contest: { select: { contestNumber: true, status: true } },
} satisfies Prisma.GameResultSelect;

const PARTICIPATION_LIST_INCLUDE = {
  games: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      numbers: true,
      normalizedCombination: true,
      origin: true,
      algorithmVersion: true,
      createdAt: true,
      results: {
        where: { contest: { status: ContestStatus.FINALIZADO } },
        select: RESULT_SELECT,
      },
    },
  },
} satisfies Prisma.ParticipationInclude;

const PARTICIPATION_DETAIL_INCLUDE = {
  ...PARTICIPATION_LIST_INCLUDE,
  user: { select: { id: true, name: true } },
} satisfies Prisma.ParticipationInclude;

type ResultRecord = Prisma.GameResultGetPayload<{
  select: typeof RESULT_SELECT;
}>;

type ParticipationListRecord = Prisma.ParticipationGetPayload<{
  include: typeof PARTICIPATION_LIST_INCLUDE;
}>;

type ParticipationDetailRecord = Prisma.ParticipationGetPayload<{
  include: typeof PARTICIPATION_DETAIL_INCLUDE;
}>;

type GameRecord = ParticipationListRecord['games'][number];

export interface GameResultView {
  contestId: string;
  contestNumber: number;
  hits: number;
  hitNumbers: number[];
  checkedAt: Date;
  resultLabel: ResultLabel;
}

export interface ParticipationGameView {
  id: string;
  numbers: number[];
  normalizedCombination: string;
  origin: GameOrigin;
  algorithmVersion: string | null;
  createdAt: Date;
  result: GameResultView | null;
}

export interface ParticipationView {
  id: string;
  targetContestNumber: number;
  amountCents: number;
  paymentStatus: PaymentStatus;
  aiGenerationStatus: AiGenerationStatus;
  createdAt: Date;
  updatedAt: Date;
  paidAt: Date | null;
  cancelledAt: Date | null;
  manualGame: ParticipationGameView | null;
  aiGame: ParticipationGameView | null;
  games: ParticipationGameView[];
}

export interface ParticipationDetailView extends ParticipationView {
  user: { id: string; name: string };
  paidByAdminId: string | null;
}

export interface CreatedParticipationView extends ParticipationView {
  manualGame: ParticipationGameView;
}

export interface CancelParticipationView {
  participationId: string;
  paymentStatus: PaymentStatus;
  cancelledAt: Date | null;
  alreadyCancelled: boolean;
}

@Injectable()
export class ParticipationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly aiGeneration: AiGenerationService,
  ) {}

  async create(
    user: AuthenticatedUser,
    dto: CreateParticipationDto,
    meta: RequestMeta,
  ): Promise<CreatedParticipationView> {
    if (!isValidCombination(dto.numbers)) {
      throw new BadRequestException({
        code: 'INVALID_COMBINATION',
        message: 'Selecione exatamente 6 numeros distintos entre 1 e 60',
      });
    }

    const numbers = sortNumbers(dto.numbers);
    const normalizedCombination = normalizeCombination(numbers);

    try {
      const { participation, game, targetContestNumber, amountCents } =
        await this.prisma.$transaction(async (tx) => {
          const settings = await tx.bolaoSettings.findUnique({
            where: { id: 'singleton' },
            select: { currentContestNumber: true },
          });

          if (!settings || settings.currentContestNumber === null) {
            throw new UnprocessableEntityException({
              code: 'CONTEST_NOT_CONFIGURED',
              message: 'O administrador ainda nao definiu o concurso atual',
            });
          }

          const paymentSettings = await tx.paymentSettings.findUnique({
            where: { id: 'singleton' },
            select: { amountCents: true },
          });

          if (!paymentSettings) {
            throw new UnprocessableEntityException({
              code: 'PAYMENT_SETTINGS_NOT_CONFIGURED',
              message: 'O valor da participacao ainda nao foi configurado',
            });
          }

          const claim = await tx.user.updateMany({
            where: { id: user.id, manualGameCreatedAt: null },
            data: { manualGameCreatedAt: new Date() },
          });

          if (claim.count === 0) {
            throw new ConflictException({
              code: 'MANUAL_GAME_ALREADY_CREATED',
              message:
                'Voce ja criou seu jogo manual. Cada participante pode criar apenas um.',
            });
          }

          const existing = await tx.game.findUnique({
            where: { normalizedCombination },
            select: { id: true },
          });

          if (existing) {
            throw this.duplicateCombination();
          }

          const snapshotContestNumber = settings.currentContestNumber;
          const snapshotAmountCents = paymentSettings.amountCents;

          const createdParticipation = await tx.participation.create({
            data: {
              userId: user.id,
              targetContestNumber: snapshotContestNumber,
              amountCents: snapshotAmountCents,
            },
            select: {
              id: true,
              targetContestNumber: true,
              amountCents: true,
              paymentStatus: true,
              aiGenerationStatus: true,
              createdAt: true,
              updatedAt: true,
              paidAt: true,
              cancelledAt: true,
            },
          });

          const createdGame = await tx.game.create({
            data: {
              userId: user.id,
              participationId: createdParticipation.id,
              numbers,
              normalizedCombination,
              origin: GameOrigin.USER,
            },
            select: {
              id: true,
              numbers: true,
              normalizedCombination: true,
              origin: true,
              algorithmVersion: true,
              createdAt: true,
            },
          });

          return {
            participation: createdParticipation,
            game: createdGame,
            targetContestNumber: snapshotContestNumber,
            amountCents: snapshotAmountCents,
          };
        });

      await this.audit.log({
        userId: user.id,
        action: 'PARTICIPATION_CREATED',
        entity: 'Participation',
        entityId: participation.id,
        metadata: {
          targetContestNumber,
          amountCents,
          gameId: game.id,
          normalizedCombination,
        },
        ...meta,
      });

      let aiOutcome: AiGenerationOutcome;

      try {
        aiOutcome = await this.aiGeneration.generateForUser(
          user.id,
          participation.id,
          meta,
        );
      } catch (error) {
        aiOutcome = {
          aiGenerationStatus: AiGenerationStatus.FAILED,
          aiGame: null,
          error:
            error instanceof Error
              ? error.message
              : 'Falha ao gerar o jogo automatico',
        };
      }

      const manualGameView: ParticipationGameView = {
        ...game,
        result: null,
      };
      const aiGameView: ParticipationGameView | null = aiOutcome.aiGame
        ? { ...aiOutcome.aiGame, result: null }
        : null;

      return {
        ...participation,
        aiGenerationStatus: aiOutcome.aiGenerationStatus,
        manualGame: manualGameView,
        aiGame: aiGameView,
        games: aiGameView
          ? [manualGameView, aiGameView]
          : [manualGameView],
      };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw this.duplicateCombination();
      }
      throw error;
    }
  }

  async restoreManualGame(
    user: AuthenticatedUser,
    dto: CreateParticipationDto,
    meta: RequestMeta,
  ): Promise<ParticipationDetailView> {
    if (!isValidCombination(dto.numbers)) {
      throw new BadRequestException({
        code: 'INVALID_COMBINATION',
        message: 'Selecione exatamente 6 numeros distintos entre 1 e 60',
      });
    }

    const numbers = sortNumbers(dto.numbers);
    const normalizedCombination = normalizeCombination(numbers);

    try {
      const { participationId, gameId } = await this.prisma.$transaction(
        async (tx) => {
          const aiGame = await tx.game.findFirst({
            where: {
              userId: user.id,
              origin: GameOrigin.AI,
              deletedAt: null,
            },
            orderBy: { createdAt: 'asc' },
            select: {
              participationId: true,
              participation: {
                select: {
                  id: true,
                  cancelledAt: true,
                  games: {
                    where: { deletedAt: null },
                    select: { origin: true },
                  },
                },
              },
            },
          });

          if (!aiGame) {
            throw new UnprocessableEntityException({
              code: 'AI_GAME_NOT_FOUND',
              message:
                'Nenhum jogo da IA encontrado para completar o jogo manual',
            });
          }

          const participation = aiGame.participation;

          if (participation.cancelledAt !== null) {
            throw new UnprocessableEntityException({
              code: 'PARTICIPATION_CANCELLED',
              message:
                'A participacao que possui o jogo da IA esta cancelada',
            });
          }

          if (
            participation.games.some(
              (game) => game.origin === GameOrigin.USER,
            )
          ) {
            throw new ConflictException({
              code: 'MANUAL_GAME_ALREADY_EXISTS',
              message: 'Esta participacao ja possui um jogo manual',
            });
          }

          const activeManualGame = await tx.game.findFirst({
            where: {
              userId: user.id,
              origin: GameOrigin.USER,
              deletedAt: null,
            },
            select: { id: true },
          });

          if (activeManualGame) {
            throw new ConflictException({
              code: 'MANUAL_GAME_ALREADY_EXISTS',
              message: 'Este participante ja possui um jogo manual ativo',
            });
          }

          const claim = await tx.user.updateMany({
            where: { id: user.id, manualGameCreatedAt: null },
            data: { manualGameCreatedAt: new Date() },
          });

          if (claim.count === 0) {
            throw new ConflictException({
              code: 'MANUAL_GAME_ALREADY_CREATED',
              message:
                'Voce ja criou seu jogo manual. Cada participante pode criar apenas um.',
            });
          }

          await tx.game.deleteMany({
            where: {
              userId: user.id,
              origin: GameOrigin.USER,
              deletedAt: { not: null },
            },
          });

          const existing = await tx.game.findUnique({
            where: { normalizedCombination },
            select: { id: true },
          });

          if (existing) {
            throw this.duplicateCombination();
          }

          const game = await tx.game.create({
            data: {
              userId: user.id,
              participationId: participation.id,
              numbers,
              normalizedCombination,
              origin: GameOrigin.USER,
            },
            select: { id: true },
          });

          return { participationId: participation.id, gameId: game.id };
        },
      );

      await this.audit.log({
        userId: user.id,
        action: 'MANUAL_GAME_RESTORED',
        entity: 'Game',
        entityId: gameId,
        metadata: {
          participationId,
          normalizedCombination,
        },
        ...meta,
      });

      return this.findOne(user, participationId);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw this.duplicateCombination();
      }
      throw error;
    }
  }

  async listMine(
    userId: string,
    query: ListParticipationsQueryDto,
  ): Promise<PaginatedResult<ParticipationView>> {
    const where: Prisma.ParticipationWhereInput = { userId };

    if (query.paymentStatus) {
      where.paymentStatus = query.paymentStatus;
    }
    if (query.contestNumber) {
      where.targetContestNumber = query.contestNumber;
    }

    const skip = (query.page - 1) * query.pageSize;
    const orderBy: Prisma.ParticipationOrderByWithRelationInput = {
      createdAt: query.sort === 'createdAt:asc' ? 'asc' : 'desc',
    };

    const [total, participations] = await this.prisma.$transaction([
      this.prisma.participation.count({ where }),
      this.prisma.participation.findMany({
        where,
        orderBy,
        skip,
        take: query.pageSize,
        include: PARTICIPATION_LIST_INCLUDE,
      }),
    ]);

    return {
      data: participations.map((participation) =>
        this.toParticipationView(participation),
      ),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async findOne(
    user: AuthenticatedUser,
    id: string,
  ): Promise<ParticipationDetailView> {
    const participation = await this.prisma.participation.findUnique({
      where: { id },
      include: PARTICIPATION_DETAIL_INCLUDE,
    });

    if (
      !participation ||
      (user.role !== Role.ADMIN && participation.userId !== user.id)
    ) {
      throw new NotFoundException({
        code: 'PARTICIPATION_NOT_FOUND',
        message: 'Participacao nao encontrada',
      });
    }

    return {
      ...this.toParticipationView(participation),
      user: participation.user,
      paidByAdminId: participation.paidByAdminId,
    };
  }

  async cancel(
    actor: AuthenticatedUser,
    id: string,
    meta: RequestMeta,
  ): Promise<CancelParticipationView> {
    const result = await this.prisma.$transaction(
      async (tx) => {
        const participation = await tx.participation.findUnique({
          where: { id },
          select: {
            id: true,
            paymentStatus: true,
            cancelledAt: true,
          },
        });

        if (!participation) {
          throw new NotFoundException({
            code: 'PARTICIPATION_NOT_FOUND',
            message: 'Participacao nao encontrada',
          });
        }

        if (participation.paymentStatus === PaymentStatus.CANCELLED) {
          return { alreadyCancelled: true, participation };
        }

        if (participation.paymentStatus === PaymentStatus.PAID) {
          throw new ConflictException({
            code: 'PAYMENT_ALREADY_PAID',
            message: 'Participacao com pagamento confirmado nao pode ser cancelada',
          });
        }

        const update = await tx.participation.updateMany({
          where: {
            id,
            paymentStatus: PaymentStatus.PENDING,
            cancelledAt: null,
          },
          data: {
            paymentStatus: PaymentStatus.CANCELLED,
            cancelledAt: new Date(),
          },
        });

        if (update.count === 0) {
          const current = await tx.participation.findUnique({
            where: { id },
            select: {
              id: true,
              paymentStatus: true,
              cancelledAt: true,
            },
          });

          if (!current) {
            throw new NotFoundException({
              code: 'PARTICIPATION_NOT_FOUND',
              message: 'Participacao nao encontrada',
            });
          }

          if (current.paymentStatus === PaymentStatus.PAID) {
            throw new ConflictException({
              code: 'PAYMENT_ALREADY_PAID',
              message:
                'Participacao com pagamento confirmado nao pode ser cancelada',
            });
          }

          return { alreadyCancelled: true, participation: current };
        }

        const updated = await tx.participation.findUniqueOrThrow({
          where: { id },
          select: {
            id: true,
            paymentStatus: true,
            cancelledAt: true,
          },
        });

        return { alreadyCancelled: false, participation: updated };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (!result.alreadyCancelled) {
      await this.audit.log({
        userId: actor.id,
        action: 'PARTICIPATION_CANCELLED',
        entity: 'Participation',
        entityId: id,
        metadata: { previousStatus: PaymentStatus.PENDING },
        ...meta,
      });
    }

    return {
      participationId: id,
      paymentStatus: result.participation.paymentStatus,
      cancelledAt: result.participation.cancelledAt,
      alreadyCancelled: result.alreadyCancelled,
    };
  }

  private toParticipationView(
    participation: ParticipationListRecord | ParticipationDetailRecord,
  ): ParticipationView {
    const games = participation.games.map((game) =>
      this.toGameView(game, participation.targetContestNumber),
    );

    return {
      id: participation.id,
      targetContestNumber: participation.targetContestNumber,
      amountCents: participation.amountCents,
      paymentStatus: participation.paymentStatus,
      aiGenerationStatus: participation.aiGenerationStatus,
      createdAt: participation.createdAt,
      updatedAt: participation.updatedAt,
      paidAt: participation.paidAt,
      cancelledAt: participation.cancelledAt,
      manualGame:
        games.find((game) => game.origin === GameOrigin.USER) ?? null,
      aiGame: games.find((game) => game.origin === GameOrigin.AI) ?? null,
      games,
    };
  }

  private toGameView(
    game: GameRecord,
    targetContestNumber: number,
  ): ParticipationGameView {
    const finalResults = game.results.filter(
      (item) => item.contest.status === ContestStatus.FINALIZADO,
    );
    const targetResult =
      finalResults.find(
        (item) => item.contest.contestNumber === targetContestNumber,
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
      numbers: game.numbers,
      normalizedCombination: game.normalizedCombination,
      origin: game.origin,
      algorithmVersion: game.algorithmVersion,
      createdAt: game.createdAt,
      result: result ? this.toResultView(result) : null,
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

  private duplicateCombination(): ConflictException {
    return new ConflictException({
      code: 'DUPLICATE_COMBINATION',
      message: 'Esta combinacao ja foi registrada. Escolha outros numeros.',
    });
  }
}
