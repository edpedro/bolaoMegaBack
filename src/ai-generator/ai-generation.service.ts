import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
  Prisma,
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
import {
  isValidCombination,
  normalizeCombination,
  sortNumbers,
} from '../common/utils/combination.util';
import { isUniqueConstraintError } from '../common/utils/prisma-error.util';
import { PrismaService } from '../prisma/prisma.service';
import { COMBINATION_GENERATOR } from './ai-generator.constants';
import { ListAiGamesQueryDto } from './dto/list-ai-games-query.dto';
import { CombinationGenerator } from './interfaces/combination-generator.interface';

const AI_GAME_SELECT = {
  id: true,
  numbers: true,
  normalizedCombination: true,
  origin: true,
  algorithmVersion: true,
  createdAt: true,
} satisfies Prisma.GameSelect;

export interface AiGameView {
  id: string;
  numbers: number[];
  normalizedCombination: string;
  origin: GameOrigin;
  algorithmVersion: string | null;
  createdAt: Date;
}

export interface AiGenerationOutcome {
  aiGenerationStatus: AiGenerationStatus;
  aiGame: AiGameView | null;
  error: string | null;
}

export interface AdminAiGameView {
  id: string;
  participationId: string;
  participantId: string;
  participantName: string;
  targetContestNumber: number;
  paymentStatus: PaymentStatus;
  aiGenerationStatus: AiGenerationStatus;
  numbers: number[];
  normalizedCombination: string;
  algorithmVersion: string | null;
  createdAt: Date;
}

@Injectable()
export class AiGenerationService {
  private readonly logger = new Logger(AiGenerationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    @Inject(COMBINATION_GENERATOR)
    private readonly generator: CombinationGenerator,
  ) {}

  get maxAttempts(): number {
    const parsed = Number(this.config.get<string>('AI_MAX_ATTEMPTS', '50'));
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 50;
  }

  async dispatch(
    participationId: string,
    meta: RequestMeta,
    actorId?: string,
  ): Promise<AiGenerationOutcome> {
    const participation = await this.prisma.participation.findUnique({
      where: { id: participationId },
      select: {
        id: true,
        userId: true,
        aiGenerationStatus: true,
        cancelledAt: true,
        paymentStatus: true,
      },
    });

    if (!participation) {
      throw new NotFoundException({
        code: 'PARTICIPATION_NOT_FOUND',
        message: 'Participacao nao encontrada',
      });
    }

    if (participation.cancelledAt !== null) {
      return {
        aiGenerationStatus: participation.aiGenerationStatus,
        aiGame: await this.findAiGameByUser(participation.userId),
        error: null,
      };
    }

    if (participation.paymentStatus !== PaymentStatus.PAID) {
      return {
        aiGenerationStatus: participation.aiGenerationStatus,
        aiGame: null,
        error: null,
      };
    }

    if (participation.aiGenerationStatus === AiGenerationStatus.PROCESSING) {
      return {
        aiGenerationStatus: participation.aiGenerationStatus,
        aiGame: await this.findAiGameByUser(participation.userId),
        error: null,
      };
    }

    return this.generateForUser(
      participation.userId,
      participationId,
      meta,
      actorId,
    );
  }

  async regenerate(
    actor: AuthenticatedUser,
    participationId: string,
    meta: RequestMeta,
  ): Promise<AiGenerationOutcome> {
    const participation = await this.prisma.participation.findUnique({
      where: { id: participationId },
      select: {
        id: true,
        userId: true,
        aiGenerationStatus: true,
        cancelledAt: true,
        paymentStatus: true,
      },
    });

    if (!participation) {
      throw new NotFoundException({
        code: 'PARTICIPATION_NOT_FOUND',
        message: 'Participacao nao encontrada',
      });
    }

    if (participation.cancelledAt !== null) {
      throw new UnprocessableEntityException({
        code: 'AI_GENERATION_NOT_ALLOWED',
        message: 'Participacao cancelada nao pode gerar jogo pela IA',
      });
    }

    if (participation.paymentStatus !== PaymentStatus.PAID) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_NOT_CONFIRMED',
        message: 'O pagamento precisa estar confirmado para gerar o jogo pela IA',
      });
    }

    if (await this.findAiGameByUser(participation.userId)) {
      throw new ConflictException({
        code: 'AI_GAME_ALREADY_EXISTS',
        message: 'Este participante ja possui um jogo gerado pela IA',
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id: participation.userId },
      select: { aiGameGeneratedAt: true },
    });

    if (user?.aiGameGeneratedAt) {
      throw new ConflictException({
        code: 'AI_GENERATION_ALREADY_DONE',
        message: 'A geracao de IA deste participante ja foi realizada',
      });
    }

    if (participation.aiGenerationStatus === AiGenerationStatus.PROCESSING) {
      throw new ConflictException({
        code: 'AI_GENERATION_IN_PROGRESS',
        message: 'A geracao automatica ja esta em andamento',
      });
    }

    if (participation.aiGenerationStatus === AiGenerationStatus.DONE) {
      throw new ConflictException({
        code: 'AI_GENERATION_ALREADY_DONE',
        message: 'A geracao automatica ja foi concluida',
      });
    }

    await this.prisma.participation.updateMany({
      where: {
        id: participationId,
        aiGenerationStatus: {
          in: [AiGenerationStatus.NOT_STARTED, AiGenerationStatus.FAILED],
        },
      },
      data: { aiGenerationStatus: AiGenerationStatus.PENDING },
    });

    await this.audit.log({
      userId: actor.id,
      action: 'GAME_AI_REGENERATION_REQUESTED',
      entity: 'Participation',
      entityId: participationId,
      ...meta,
    });

    return this.generateForUser(
      participation.userId,
      participationId,
      meta,
      actor.id,
    );
  }

  async listAiGames(
    query: ListAiGamesQueryDto,
  ): Promise<PaginatedResult<AdminAiGameView>> {
    const participationWhere: Prisma.ParticipationWhereInput = {};
    if (query.contestNumber) {
      participationWhere.targetContestNumber = query.contestNumber;
    }
    if (query.search?.trim()) {
      participationWhere.user = {
        name: { contains: query.search.trim(), mode: 'insensitive' },
      };
    }

    const where: Prisma.GameWhereInput = {
      origin: GameOrigin.AI,
      deletedAt: null,
      ...(Object.keys(participationWhere).length > 0
        ? { participation: { is: participationWhere } }
        : {}),
    };

    const skip = (query.page - 1) * query.pageSize;

    const [total, games] = await this.prisma.$transaction([
      this.prisma.game.count({ where }),
      this.prisma.game.findMany({
        where,
        orderBy: {
          createdAt: query.sort === 'createdAt:asc' ? 'asc' : 'desc',
        },
        skip,
        take: query.pageSize,
        include: {
          participation: {
            select: {
              targetContestNumber: true,
              paymentStatus: true,
              aiGenerationStatus: true,
              user: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    return {
      data: games.map((game) => ({
        id: game.id,
        participationId: game.participationId,
        participantId: game.participation.user.id,
        participantName: game.participation.user.name,
        targetContestNumber: game.participation.targetContestNumber,
        paymentStatus: game.participation.paymentStatus,
        aiGenerationStatus: game.participation.aiGenerationStatus,
        numbers: game.numbers,
        normalizedCombination: game.normalizedCombination,
        algorithmVersion: game.algorithmVersion,
        createdAt: game.createdAt,
      })),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async generateForUser(
    userId: string,
    participationId: string,
    meta: RequestMeta,
    actorId?: string,
  ): Promise<AiGenerationOutcome> {
    const existing = await this.findAiGameByUser(userId);
    if (existing) {
      await this.markDone(participationId);
      await this.ensureUserFlag(userId);
      return {
        aiGenerationStatus: AiGenerationStatus.DONE,
        aiGame: existing,
        error: null,
      };
    }

    let lastError = 'Nao foi possivel gerar uma combinacao inedita';

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      let generated;
      try {
        generated = await this.generator.generate();
      } catch (error) {
        lastError = this.errorMessage(error);
        break;
      }

      if (!isValidCombination(generated.numbers)) {
        lastError = 'O gerador retornou uma combinacao invalida';
        continue;
      }

      const numbers = sortNumbers(generated.numbers);
      const normalizedCombination = normalizeCombination(numbers);

      try {
        const game = await this.prisma.game.create({
          data: {
            userId,
            participationId,
            numbers,
            normalizedCombination,
            origin: GameOrigin.AI,
            algorithmVersion: generated.algorithmVersion,
          },
          select: AI_GAME_SELECT,
        });

        await this.markDone(participationId);
        await this.ensureUserFlag(userId);

        await this.audit.log({
          userId: actorId ?? null,
          action: 'GAME_AI_GENERATED',
          entity: 'Game',
          entityId: game.id,
          metadata: {
            participationId,
            normalizedCombination,
            algorithmVersion: generated.algorithmVersion,
            attempts: attempt,
          },
          ...meta,
        });

        return {
          aiGenerationStatus: AiGenerationStatus.DONE,
          aiGame: game,
          error: null,
        };
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const aiExisting = await this.findAiGameByUser(userId);
          if (aiExisting) {
            await this.markDone(participationId);
            await this.ensureUserFlag(userId);
            return {
              aiGenerationStatus: AiGenerationStatus.DONE,
              aiGame: aiExisting,
              error: null,
            };
          }

          lastError = 'Combinacao ja existente';
          continue;
        }

        lastError = this.errorMessage(error);
        break;
      }
    }

    await this.prisma.participation.updateMany({
      where: { id: participationId },
      data: { aiGenerationStatus: AiGenerationStatus.FAILED },
    });

    await this.audit.log({
      userId: actorId ?? null,
      action: 'GAME_AI_FAILED',
      entity: 'Participation',
      entityId: participationId,
      metadata: { error: lastError, maxAttempts: this.maxAttempts },
      ...meta,
    });

    this.logger.warn(
      `Falha na geracao AI da participacao ${participationId}: ${lastError}`,
    );

    return {
      aiGenerationStatus: AiGenerationStatus.FAILED,
      aiGame: null,
      error: lastError,
    };
  }

  private async markDone(participationId: string): Promise<void> {
    await this.prisma.participation.updateMany({
      where: { id: participationId },
      data: { aiGenerationStatus: AiGenerationStatus.DONE },
    });
  }

  private async ensureUserFlag(userId: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId, aiGameGeneratedAt: null },
      data: { aiGameGeneratedAt: new Date() },
    });
  }

  private async findAiGameByUser(userId: string): Promise<AiGameView | null> {
    return this.prisma.game.findFirst({
      where: { userId, origin: GameOrigin.AI },
      select: AI_GAME_SELECT,
    });
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
