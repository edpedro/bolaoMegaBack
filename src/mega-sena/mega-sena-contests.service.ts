import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ContestStatus, Prisma } from '@prisma/client';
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
  sortNumbers,
} from '../common/utils/combination.util';
import { isUniqueConstraintError } from '../common/utils/prisma-error.util';
import { PrismaService } from '../prisma/prisma.service';
import { StatisticsService } from '../statistics/statistics.service';
import { CreateContestDto } from './dto/create-contest.dto';
import { ListContestsQueryDto } from './dto/list-contests-query.dto';
import { UpdateContestDto } from './dto/update-contest.dto';
import {
  CONTEST_INCLUDE,
  toContestView,
} from './mega-sena.mapper';
import { MegaSenaResultsService } from './mega-sena-results.service';
import {
  ContestCheckResult,
  ContestDeletionResult,
  ContestView,
} from './mega-sena.types';

const PRIZE_ESTIMATED_FIXED_CENTS = 1_000_000_000 * 100; // 1 bilhão em centavos

@Injectable()
export class MegaSenaContestsService {
  private readonly logger = new Logger(MegaSenaContestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly results: MegaSenaResultsService,
    private readonly statistics: StatisticsService,
  ) {}

  async list(
    query: ListContestsQueryDto,
  ): Promise<PaginatedResult<ContestView>> {
    if (query.latestOnly) {
      const latest = await this.prisma.megaSenaContest.findFirst({
        orderBy: { contestNumber: 'desc' },
        include: CONTEST_INCLUDE,
      });

      return {
        data: latest ? [toContestView(latest)] : [],
        meta: buildPaginationMeta(1, 1, latest ? 1 : 0),
      };
    }

    const skip = (query.page - 1) * query.pageSize;

    const where: Record<string, unknown> = {};
    if (query.status) {
      where.status = query.status;
    }

    const [total, contests] = await this.prisma.$transaction([
      this.prisma.megaSenaContest.count({ where }),
      this.prisma.megaSenaContest.findMany({
        where,
        orderBy: { contestNumber: 'desc' },
        skip,
        take: query.pageSize,
        include: CONTEST_INCLUDE,
      }),
    ]);

    return {
      data: contests.map((contest) => toContestView(contest)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async latest(): Promise<ContestView> {
    const contest = await this.prisma.megaSenaContest.findFirst({
      orderBy: { contestNumber: 'desc' },
      include: CONTEST_INCLUDE,
    });

    if (!contest) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Nenhum concurso cadastrado',
      });
    }

    return toContestView(contest);
  }

  async findOne(id: string): Promise<ContestView> {
    const contest = await this.prisma.megaSenaContest.findUnique({
      where: { id },
      include: CONTEST_INCLUDE,
    });

    if (!contest) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado',
      });
    }

    return toContestView(contest);
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateContestDto,
    meta: RequestMeta,
  ): Promise<ContestCheckResult> {
    const numbers = this.normalizeNumbers(dto.numbers);

    const existing = await this.prisma.megaSenaContest.findUnique({
      where: { contestNumber: dto.contestNumber },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'CONTEST_ALREADY_EXISTS',
        message: 'Ja existe um concurso com este numero',
      });
    }

    let contest;
    try {
      contest = await this.prisma.megaSenaContest.create({
        data: {
          contestNumber: dto.contestNumber,
          drawDate: dto.drawDate,
          numbers,
          prizeEstimated: PRIZE_ESTIMATED_FIXED_CENTS,
          status: dto.status ?? ContestStatus.ABERTO,
          createdById: actor.id,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: 'CONTEST_ALREADY_EXISTS',
          message: 'Ja existe um concurso com este numero',
        });
      }
      throw error;
    }

    contest = await this.prisma.megaSenaContest.findUnique({
      where: { id: contest.id },
      include: CONTEST_INCLUDE,
    });

    if (!contest) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado apos criacao',
      });
    }

    await this.audit.log({
      userId: actor.id,
      action: 'CONTEST_CREATED',
      entity: 'MegaSenaContest',
      entityId: contest.id,
      metadata: {
        contestNumber: contest.contestNumber,
        drawDate: contest.drawDate,
        numbers: contest.numbers,
        status: contest.status,
        prizeEstimated: contest.prizeEstimated,
      },
      ...meta,
    });

    let result: ContestCheckResult;
    if (contest.status === ContestStatus.FINALIZADO) {
      result = await this.results.checkContest(contest.id);
    } else {
      result = {
        contest: toContestView(contest),
        checkedGames: 0,
        resultsSummary: {
          checkedGames: 0,
          byHits: { '0': 0, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6': 0 },
          quadra: 0,
          quina: 0,
          sena: 0,
        },
      };
    }
    await this.refreshStatisticsSafely();

    return result;
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateContestDto,
    meta: RequestMeta,
  ): Promise<ContestCheckResult> {
    const existing = await this.prisma.megaSenaContest.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado',
      });
    }

    const data: Prisma.MegaSenaContestUpdateInput = {};
    if (dto.drawDate !== undefined) {
      data.drawDate = dto.drawDate;
    }
    if (dto.numbers !== undefined) {
      data.numbers = this.normalizeNumbers(dto.numbers);
      if (new Set(data.numbers).size !== data.numbers.length) {
        throw new BadRequestException({
          code: 'DUPLICATE_NUMBERS',
          message: 'Nao e permitido cadastrar numeros duplicados no mesmo concurso',
        });
      }
    }
    if (dto.prizeEstimated !== undefined) {
      // Valor do prêmio é fixo: 1 bilhão, não pode ser alterado
    }
    if (dto.status !== undefined) {
      data.status = dto.status;
      if (dto.status === ContestStatus.FINALIZADO) {
        const nums = ((data.numbers as number[] | undefined) ??
          existing.numbers) as number[];
        if (!nums || nums.length !== 6) {
          throw new BadRequestException({
            code: 'CONTEST_CANNOT_FINALIZE_WITHOUT_NUMBERS',
            message: 'Nao e possivel finalizar um concurso sem os seis numeros sorteados',
          });
        }
      }
    }

    await this.prisma.megaSenaContest.update({
      where: { id },
      data,
    });

    // Ao sair do status FINALIZADO (reabrir ou cancelar), as conferências
    // deixam de ser válidas e precisam ser removidas para não continuarem
    // destacando acertos na tela de jogos.
    const nextStatus = data.status ?? existing.status;
    if (nextStatus !== ContestStatus.FINALIZADO) {
      await this.prisma.gameResult.deleteMany({ where: { contestId: id } });
    }

    await this.audit.log({
      userId: actor.id,
      action: 'CONTEST_UPDATED',
      entity: 'MegaSenaContest',
      entityId: id,
      metadata: {
        reason: dto.reason,
        previous: {
          drawDate: existing.drawDate,
          numbers: existing.numbers,
          status: existing.status,
          prizeEstimated: existing.prizeEstimated,
        },
        updated: {
          drawDate: data.drawDate ?? existing.drawDate,
          numbers: data.numbers ?? existing.numbers,
          status: data.status ?? existing.status,
          prizeEstimated: data.prizeEstimated ?? existing.prizeEstimated,
        },
      },
      ...meta,
    });

    const updated = await this.prisma.megaSenaContest.findUnique({
      where: { id },
      include: CONTEST_INCLUDE,
    });

    if (!updated) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado apos atualizacao',
      });
    }

    let result: ContestCheckResult;
    if (updated?.status === ContestStatus.FINALIZADO) {
      result = await this.results.checkContest(id);
    } else {
      result = {
        contest: toContestView(updated!),
        checkedGames: 0,
        resultsSummary: {
          checkedGames: 0,
          byHits: { '0': 0, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, '6': 0 },
          quadra: 0,
          quina: 0,
          sena: 0,
        },
      };
    }
    await this.refreshStatisticsSafely();

    return result;
  }

  async recheck(
    actor: AuthenticatedUser,
    id: string,
    meta: RequestMeta,
  ): Promise<ContestCheckResult> {
    const contest = await this.prisma.megaSenaContest.findUnique({
      where: { id },
      select: { id: true, status: true },
    });

    if (!contest) {
      throw new NotFoundException({
        code: 'CONTEST_NOT_FOUND',
        message: 'Concurso nao encontrado',
      });
    }

    if (contest.status !== ContestStatus.FINALIZADO) {
      throw new BadRequestException({
        code:
          contest.status === ContestStatus.CANCELADO
            ? 'CONTEST_CANCELED'
            : 'CONTEST_NOT_FINALIZED',
        message:
          contest.status === ContestStatus.CANCELADO
            ? 'Nao e possivel conferir um concurso cancelado'
            : 'Só é possível conferir concursos com status FINALIZADO',
      });
    }

    const result = await this.results.checkContest(id);

    await this.audit.log({
      userId: actor.id,
      action: 'CONTEST_RECHECKED',
      entity: 'MegaSenaContest',
      entityId: id,
      metadata: {
        checkedGames: result.checkedGames,
        resultsSummary: result.resultsSummary,
      },
      ...meta,
    });

    await this.refreshStatisticsSafely();

    return result;
  }

  async remove(
    actor: AuthenticatedUser,
    id: string,
    meta: RequestMeta,
  ): Promise<ContestDeletionResult> {
    return this.prisma.$transaction(
      async (tx) => {
        const contest = await tx.megaSenaContest.findUnique({
          where: { id },
          select: {
            id: true,
            contestNumber: true,
            drawDate: true,
            numbers: true,
            prizeEstimated: true,
            status: true,
            createdById: true,
            createdAt: true,
            updatedAt: true,
            _count: { select: { results: true } },
          },
        });

        if (!contest) {
          throw new NotFoundException({
            code: 'CONTEST_NOT_FOUND',
            message: 'Concurso nao encontrado',
          });
        }

        const removedResults = contest._count.results;
        const deletedAt = new Date();

        // Remove as conferencias vinculadas antes do concurso para nao deixar
        // registros orfaos. A operacao e atomica: ou tudo e removido, ou nada.
        if (removedResults > 0) {
          await tx.gameResult.deleteMany({ where: { contestId: id } });
        }

        await tx.megaSenaContest.delete({ where: { id } });

        await tx.auditLog.create({
          data: {
            userId: actor.id,
            action: 'CONTEST_DELETED',
            entity: 'MegaSenaContest',
            entityId: id,
            metadata: {
              contestNumber: contest.contestNumber,
              drawDate: contest.drawDate.toISOString(),
              numbers: contest.numbers,
              prizeEstimated: contest.prizeEstimated.toString(),
              status: contest.status,
              createdById: contest.createdById,
              createdAt: contest.createdAt.toISOString(),
              updatedAt: contest.updatedAt.toISOString(),
              removedResults,
              deletedAt: deletedAt.toISOString(),
            },
            ip: meta.ip,
            userAgent: meta.userAgent,
          },
        });

        return {
          id: contest.id,
          contestNumber: contest.contestNumber,
          status: contest.status,
          removedResults,
          deletedAt,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private normalizeNumbers(numbers: readonly number[]): number[] {
    const sorted = sortNumbers(numbers);
    if (!isValidCombination(sorted)) {
      throw new BadRequestException({
        code: 'INVALID_COMBINATION',
        message: 'Informe 6 dezenas distintas entre 1 e 60',
      });
    }
    return sorted;
  }

  private async refreshStatisticsSafely(): Promise<void> {
    try {
      await this.statistics.refreshNumberStatistics();
    } catch (error) {
      this.logger.warn(
        `Falha ao atualizar NumberStatistics: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
