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
  Role,
} from '@prisma/client';
import { Workbook } from 'exceljs';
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
import { decryptCpf } from '../common/utils/cpf.util';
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

export interface AiGamesExportResult {
  buffer: Buffer;
  filename: string;
  total: number;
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
    const where = this.buildAiGamesWhere(query);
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

  async exportGames(
    actor: AuthenticatedUser,
    query: ListAiGamesQueryDto,
    meta: RequestMeta,
  ): Promise<AiGamesExportResult> {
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
      origin: { in: [GameOrigin.USER, GameOrigin.AI] },
      deletedAt: null,
      ...(Object.keys(participationWhere).length > 0
        ? { participation: { is: participationWhere } }
        : {}),
    };

    const [games, usersWithoutParticipation] = await Promise.all([
      this.prisma.game.findMany({
        where,
        orderBy: {
          createdAt: query.sort === 'createdAt:asc' ? 'asc' : 'desc',
        },
        include: {
          participation: {
            select: {
              targetContestNumber: true,
              paymentStatus: true,
              aiGenerationStatus: true,
              amountCents: true,
              createdAt: true,
              paidAt: true,
              cancelledAt: true,
              user: { select: { name: true, cpfEncrypted: true } },
            },
          },
        },
      }),
      this.prisma.user.findMany({
        where: {
          role: Role.USER,
          participations: { none: {} },
          ...(query.search?.trim()
            ? {
                name: {
                  contains: query.search.trim(),
                  mode: 'insensitive' as const,
                },
              }
            : {}),
        },
        orderBy: { name: 'asc' },
        select: { name: true, cpfEncrypted: true },
      }),
    ]);

    const workbook = new Workbook();
    workbook.creator = 'Bolao dos Amigos';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Jogos');
    sheet.columns = [
      { header: 'Participante', key: 'participantName', width: 32 },
      { header: 'CPF', key: 'cpf', width: 18 },
      { header: 'Concurso', key: 'contestNumber', width: 12 },
      { header: 'Tipo', key: 'origin', width: 10 },
      { header: 'Dezenas', key: 'numbers', width: 26 },
      { header: 'Algoritmo', key: 'algorithmVersion', width: 16 },
      { header: 'Status', key: 'paymentStatus', width: 14 },
      { header: 'Status IA', key: 'aiGenerationStatus', width: 16 },
      { header: 'Valor', key: 'amount', width: 14 },
      { header: 'Jogo criado em', key: 'createdAt', width: 20 },
      { header: 'Participacao criada em', key: 'participationCreatedAt', width: 22 },
      { header: 'Pago em', key: 'paidAt', width: 20 },
      { header: 'Cancelado em', key: 'cancelledAt', width: 20 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.height = 22;

    for (const game of games) {
      const participation = game.participation;
      const row = sheet.addRow({
        participantName: participation.user.name,
        cpf: this.formatStoredCpf(participation.user.cpfEncrypted),
        contestNumber: participation.targetContestNumber,
        origin: game.origin === GameOrigin.AI ? 'IA' : 'Manual',
        numbers: this.formatNumbers(game.numbers),
        algorithmVersion:
          game.origin === GameOrigin.AI
            ? game.algorithmVersion ?? '—'
            : '—',
        paymentStatus: this.paymentStatusLabel(participation.paymentStatus),
        aiGenerationStatus: this.aiStatusLabel(
          participation.aiGenerationStatus,
        ),
        amount: participation.amountCents / 100,
        createdAt: game.createdAt,
        participationCreatedAt: participation.createdAt,
        paidAt: participation.paidAt,
        cancelledAt: participation.cancelledAt,
      });

      row.getCell('cpf').numFmt = '@';
      row.getCell('amount').numFmt = '"R$" #,##0.00';
      row.getCell('createdAt').numFmt = 'dd/mm/yyyy hh:mm';
      row.getCell('participationCreatedAt').numFmt = 'dd/mm/yyyy hh:mm';
      row.getCell('paidAt').numFmt = 'dd/mm/yyyy hh:mm';
      row.getCell('cancelledAt').numFmt = 'dd/mm/yyyy hh:mm';

      const statusColor =
        participation.paymentStatus === PaymentStatus.PAID
          ? 'FF15803D'
          : participation.paymentStatus === PaymentStatus.PENDING
            ? 'FFB45309'
            : 'FFB91C1C';
      row.getCell('paymentStatus').font = {
        bold: true,
        color: { argb: statusColor },
      };
    }

    for (const user of usersWithoutParticipation) {
      const row = sheet.addRow({
        participantName: user.name,
        cpf: this.formatStoredCpf(user.cpfEncrypted),
        contestNumber: '—',
        origin: 'Sem participação',
        numbers: '—',
        algorithmVersion: '—',
        paymentStatus: 'Sem participação',
        aiGenerationStatus: '—',
        amount: null,
        createdAt: null,
        participationCreatedAt: null,
        paidAt: null,
        cancelledAt: null,
      });
      row.getCell('cpf').numFmt = '@';
      row.getCell('paymentStatus').font = {
        bold: true,
        color: { argb: 'FF64748B' },
      };
    }

    const totalRows = games.length + usersWithoutParticipation.length;

    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(totalRows + 1, 1), column: 13 },
    };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const stamp = new Date()
      .toISOString()
      .replace(/[-:T]/g, '')
      .slice(0, 12);
    const filename = `bolao-jogos-${stamp}.xlsx`;

    await this.audit.log({
      userId: actor.id,
      action: 'GAMES_EXPORTED',
      entity: 'Game',
      metadata: {
        total: totalRows,
        games: games.length,
        withoutParticipation: usersWithoutParticipation.length,
        search: query.search?.trim() || null,
        contestNumber: query.contestNumber ?? null,
      },
      ...meta,
    });

    return { buffer, filename, total: totalRows };
  }

  private formatNumbers(numbers: number[] | undefined): string {
    if (!numbers || numbers.length === 0) {
      return '—';
    }
    return numbers
      .map((number) => String(number).padStart(2, '0'))
      .join(' - ');
  }

  private buildAiGamesWhere(query: ListAiGamesQueryDto): Prisma.GameWhereInput {
    const participationWhere: Prisma.ParticipationWhereInput = {};
    if (query.contestNumber) {
      participationWhere.targetContestNumber = query.contestNumber;
    }
    if (query.search?.trim()) {
      participationWhere.user = {
        name: { contains: query.search.trim(), mode: 'insensitive' },
      };
    }

    return {
      origin: GameOrigin.AI,
      deletedAt: null,
      ...(Object.keys(participationWhere).length > 0
        ? { participation: { is: participationWhere } }
        : {}),
    };
  }

  private formatStoredCpf(cpfEncrypted: string): string {
    try {
      const cpf = decryptCpf(
        cpfEncrypted,
        this.config.getOrThrow<string>('CPF_ENC_KEY'),
      );
      return cpf.length === 11
        ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
        : cpf;
    } catch {
      return 'CPF indisponivel';
    }
  }

  private paymentStatusLabel(status: PaymentStatus): string {
    const labels: Record<PaymentStatus, string> = {
      [PaymentStatus.PENDING]: 'Pendente',
      [PaymentStatus.PAID]: 'Pago',
      [PaymentStatus.CANCELLED]: 'Cancelado',
    };
    return labels[status] ?? status;
  }

  private aiStatusLabel(status: AiGenerationStatus): string {
    const labels: Record<AiGenerationStatus, string> = {
      [AiGenerationStatus.NOT_STARTED]: 'Nao iniciada',
      [AiGenerationStatus.PENDING]: 'Pendente',
      [AiGenerationStatus.PROCESSING]: 'Processando',
      [AiGenerationStatus.DONE]: 'Concluida',
      [AiGenerationStatus.FAILED]: 'Falhou',
    };
    return labels[status] ?? status;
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
