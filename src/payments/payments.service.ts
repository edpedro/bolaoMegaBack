import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { AiGenerationService, AiGameView } from '../ai-generator/ai-generation.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { ConfirmPaymentDto } from './dto/confirm-payment.dto';
import {
  ListAdminPaymentsQueryDto,
  PaymentSortOption,
} from './dto/list-admin-payments-query.dto';

const ADMIN_PAYMENT_INCLUDE = {
  user: { select: { id: true, name: true } },
  games: {
    where: { deletedAt: null },
    select: { numbers: true, origin: true },
  },
} satisfies Prisma.ParticipationInclude;

const PAYMENT_DETAIL_INCLUDE = {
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
    },
  },
} satisfies Prisma.ParticipationInclude;

type AdminPaymentRecord = Prisma.ParticipationGetPayload<{
  include: typeof ADMIN_PAYMENT_INCLUDE;
}>;

type PaymentDetailRecord = Prisma.ParticipationGetPayload<{
  include: typeof PAYMENT_DETAIL_INCLUDE;
}>;

export interface PaymentSettingsView {
  amountCents: number;
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  qrCodeImage: string | null;
  pixCopyPaste: string;
  updatedAt: Date;
}

export interface AdminPaymentListItem {
  participationId: string;
  participantId: string;
  participantName: string;
  targetContestNumber: number;
  amountCents: number;
  paymentStatus: PaymentStatus;
  aiGenerationStatus: AiGenerationStatus;
  createdAt: Date;
  paidAt: Date | null;
  cancelledAt: Date | null;
  manualNumbers: number[];
  aiNumbers: number[] | null;
}

export interface ParticipationPaymentView {
  participationId: string;
  targetContestNumber: number;
  amountCents: number;
  paymentStatus: PaymentStatus;
  aiGenerationStatus: AiGenerationStatus;
  createdAt: Date;
  paidAt: Date | null;
  paidByAdminId: string | null;
  cancelledAt: Date | null;
  manualNumbers: number[];
  aiGame: AiGameView | null;
  pix: PaymentSettingsView | null;
}

export interface ConfirmPaymentResult {
  participationId: string;
  paymentStatus: PaymentStatus;
  paidAt: Date | null;
  paidByAdminId: string | null;
  alreadyConfirmed: boolean;
  aiGenerationStatus: AiGenerationStatus;
  aiGame: AiGameView | null;
  aiError: string | null;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly aiGeneration: AiGenerationService,
  ) {}

  async getSettings(): Promise<PaymentSettingsView> {
    const settings = await this.prisma.paymentSettings.findUnique({
      where: { id: 'singleton' },
    });

    if (!settings) {
      throw new UnprocessableEntityException({
        code: 'PAYMENT_SETTINGS_NOT_CONFIGURED',
        message: 'A configuracao de PIX ainda nao foi cadastrada',
      });
    }

    return this.toSettingsView(settings);
  }

  async getParticipationPayment(
    user: AuthenticatedUser,
    participationId: string,
  ): Promise<ParticipationPaymentView> {
    const participation = await this.prisma.participation.findUnique({
      where: { id: participationId },
      include: PAYMENT_DETAIL_INCLUDE,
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

    const manual = participation.games.find(
      (game) => game.origin === GameOrigin.USER,
    );
    const ai = participation.games.find((game) => game.origin === GameOrigin.AI);

    let pix: PaymentSettingsView | null = null;
    if (participation.paymentStatus === PaymentStatus.PENDING) {
      const settings = await this.prisma.paymentSettings.findUnique({
        where: { id: 'singleton' },
      });
      pix = settings ? this.toSettingsView(settings) : null;
    }

    return {
      participationId: participation.id,
      targetContestNumber: participation.targetContestNumber,
      amountCents: participation.amountCents,
      paymentStatus: participation.paymentStatus,
      aiGenerationStatus: participation.aiGenerationStatus,
      createdAt: participation.createdAt,
      paidAt: participation.paidAt,
      paidByAdminId: participation.paidByAdminId,
      cancelledAt: participation.cancelledAt,
      manualNumbers: manual?.numbers ?? [],
      aiGame: ai
        ? {
            id: ai.id,
            numbers: ai.numbers,
            normalizedCombination: ai.normalizedCombination,
            origin: ai.origin,
            algorithmVersion: ai.algorithmVersion,
            createdAt: ai.createdAt,
          }
        : null,
      pix,
    };
  }

  async listAdmin(
    query: ListAdminPaymentsQueryDto,
  ): Promise<PaginatedResult<AdminPaymentListItem>> {
    const where = this.buildAdminWhere(query);
    const skip = (query.page - 1) * query.pageSize;

    const [total, participations] = await this.prisma.$transaction([
      this.prisma.participation.count({ where }),
      this.prisma.participation.findMany({
        where,
        orderBy: this.orderBy(query.sort),
        skip,
        take: query.pageSize,
        include: ADMIN_PAYMENT_INCLUDE,
      }),
    ]);

    return {
      data: participations.map((participation) =>
        this.toAdminPaymentItem(participation),
      ),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async confirm(
    actor: AuthenticatedUser,
    participationId: string,
    dto: ConfirmPaymentDto | undefined,
    meta: RequestMeta,
  ): Promise<ConfirmPaymentResult> {
    const result = await this.prisma.$transaction(
      async (tx) => {
        const participation = await tx.participation.findUnique({
          where: { id: participationId },
          select: {
            id: true,
            paymentStatus: true,
            paidAt: true,
            paidByAdminId: true,
            aiGenerationStatus: true,
            cancelledAt: true,
          },
        });

        if (!participation) {
          throw new NotFoundException({
            code: 'PARTICIPATION_NOT_FOUND',
            message: 'Participacao nao encontrada',
          });
        }

        if (
          participation.paymentStatus === PaymentStatus.CANCELLED ||
          participation.cancelledAt !== null
        ) {
          throw new ConflictException({
            code: 'PAYMENT_CANCELLED',
            message: 'Participacao cancelada nao pode ter o pagamento confirmado',
          });
        }

        if (participation.paymentStatus === PaymentStatus.PAID) {
          return { alreadyConfirmed: true, participation };
        }

        const paidAt = new Date();
        const update = await tx.participation.updateMany({
          where: {
            id: participationId,
            paymentStatus: PaymentStatus.PENDING,
            cancelledAt: null,
          },
          data: {
            paymentStatus: PaymentStatus.PAID,
            paidAt,
            paidByAdminId: actor.id,
            aiGenerationStatus: AiGenerationStatus.PENDING,
          },
        });

        if (update.count === 0) {
          const current = await tx.participation.findUnique({
            where: { id: participationId },
            select: {
              id: true,
              paymentStatus: true,
              paidAt: true,
              paidByAdminId: true,
              aiGenerationStatus: true,
              cancelledAt: true,
            },
          });

          if (!current) {
            throw new NotFoundException({
              code: 'PARTICIPATION_NOT_FOUND',
              message: 'Participacao nao encontrada',
            });
          }

          if (
            current.paymentStatus === PaymentStatus.CANCELLED ||
            current.cancelledAt !== null
          ) {
            throw new ConflictException({
              code: 'PAYMENT_CANCELLED',
              message:
                'Participacao cancelada nao pode ter o pagamento confirmado',
            });
          }

          return { alreadyConfirmed: true, participation: current };
        }

        const updated = await tx.participation.findUniqueOrThrow({
          where: { id: participationId },
          select: {
            id: true,
            paymentStatus: true,
            paidAt: true,
            paidByAdminId: true,
            aiGenerationStatus: true,
            cancelledAt: true,
          },
        });

        return { alreadyConfirmed: false, participation: updated };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (!result.alreadyConfirmed) {
      await this.audit.log({
        userId: actor.id,
        action: 'PAYMENT_CONFIRMED',
        entity: 'Participation',
        entityId: participationId,
        metadata: { note: dto?.note ?? null },
        ...meta,
      });
    }

    let ai: {
      aiGenerationStatus: AiGenerationStatus;
      aiGame: AiGameView | null;
      error: string | null;
    };

    try {
      ai = await this.aiGeneration.dispatch(participationId, meta, actor.id);
    } catch (error) {
      ai = {
        aiGenerationStatus: AiGenerationStatus.FAILED,
        aiGame: null,
        error:
          error instanceof Error
            ? error.message
            : 'Falha ao disparar a geracao automatica',
      };
    }

    return {
      participationId,
      paymentStatus: result.participation.paymentStatus,
      paidAt: result.participation.paidAt,
      paidByAdminId: result.participation.paidByAdminId,
      alreadyConfirmed: result.alreadyConfirmed,
      aiGenerationStatus: ai.aiGenerationStatus,
      aiGame: ai.aiGame,
      aiError: ai.error,
    };
  }

  private buildAdminWhere(
    query: ListAdminPaymentsQueryDto,
  ): Prisma.ParticipationWhereInput {
    const where: Prisma.ParticipationWhereInput = {};

    if (query.status) {
      where.paymentStatus = query.status;
    }
    if (query.search?.trim()) {
      where.user = {
        name: { contains: query.search.trim(), mode: 'insensitive' },
      };
    }
    if (query.from || query.to) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (query.from) {
        createdAt.gte = new Date(query.from);
      }
      if (query.to) {
        createdAt.lte = this.endOfDay(query.to);
      }
      where.createdAt = createdAt;
    }

    return where;
  }

  private endOfDay(value: string): Date {
    const date = new Date(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      date.setUTCHours(23, 59, 59, 999);
    }
    return date;
  }

  private orderBy(
    sort: PaymentSortOption,
  ): Prisma.ParticipationOrderByWithRelationInput {
    return { createdAt: sort === 'createdAt:asc' ? 'asc' : 'desc' };
  }

  private toAdminPaymentItem(
    participation: AdminPaymentRecord,
  ): AdminPaymentListItem {
    const manual = participation.games.find(
      (game) => game.origin === GameOrigin.USER,
    );
    const ai = participation.games.find((game) => game.origin === GameOrigin.AI);

    return {
      participationId: participation.id,
      participantId: participation.user.id,
      participantName: participation.user.name,
      targetContestNumber: participation.targetContestNumber,
      amountCents: participation.amountCents,
      paymentStatus: participation.paymentStatus,
      aiGenerationStatus: participation.aiGenerationStatus,
      createdAt: participation.createdAt,
      paidAt: participation.paidAt,
      cancelledAt: participation.cancelledAt,
      manualNumbers: manual?.numbers ?? [],
      aiNumbers: ai?.numbers ?? null,
    };
  }

  private toSettingsView(settings: {
    amountCents: number;
    pixKey: string;
    receiverName: string;
    receiverCity: string;
    qrCodeImage: string | null;
    pixCopyPaste: string;
    updatedAt: Date;
  }): PaymentSettingsView {
    return {
      amountCents: settings.amountCents,
      pixKey: settings.pixKey,
      receiverName: settings.receiverName,
      receiverCity: settings.receiverCity,
      qrCodeImage: settings.qrCodeImage,
      pixCopyPaste: settings.pixCopyPaste,
      updatedAt: settings.updatedAt,
    };
  }
}
