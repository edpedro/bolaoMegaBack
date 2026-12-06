import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

export interface AuditEntry {
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}

export interface AuditLogView {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  userId: string | null;
  user: { id: string; name: string } | null;
  metadata: Prisma.JsonValue | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

const AUDIT_LOG_INCLUDE = {
  user: { select: { id: true, name: true } },
} satisfies Prisma.AuditLogInclude;

type AuditLogRecord = Prisma.AuditLogGetPayload<{
  include: typeof AUDIT_LOG_INCLUDE;
}>;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          userId: entry.userId ?? null,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId ?? null,
          metadata: entry.metadata as Prisma.InputJsonValue | undefined,
          ip: entry.ip,
          userAgent: entry.userAgent,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao registrar auditoria ${entry.action}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async list(
    query: ListAuditLogsQueryDto,
  ): Promise<PaginatedResult<AuditLogView>> {
    if (query.from && query.to && query.from.getTime() > query.to.getTime()) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: 'A data inicial nao pode ser posterior a data final',
      });
    }

    const where: Prisma.AuditLogWhereInput = {};
    if (query.action) {
      where.action = query.action;
    }
    if (query.entity) {
      where.entity = query.entity;
    }
    if (query.entityId) {
      where.entityId = query.entityId;
    }
    if (query.userId) {
      where.userId = query.userId;
    }
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }

    const skip = (query.page - 1) * query.pageSize;

    const [total, logs] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: {
          createdAt: query.sort === 'createdAt:asc' ? 'asc' : 'desc',
        },
        skip,
        take: query.pageSize,
        include: AUDIT_LOG_INCLUDE,
      }),
    ]);

    return {
      data: logs.map((log) => this.toView(log)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  private toView(log: AuditLogRecord): AuditLogView {
    return {
      id: log.id,
      action: log.action,
      entity: log.entity,
      entityId: log.entityId,
      userId: log.userId,
      user: log.user,
      metadata: log.metadata ?? null,
      ip: log.ip,
      userAgent: log.userAgent,
      createdAt: log.createdAt,
    };
  }
}
