import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentStatus, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  buildPaginationMeta,
  PaginatedResult,
} from '../common/pagination';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { decryptCpf, maskCpf } from '../common/utils/cpf.util';
import { PrismaService } from '../prisma/prisma.service';
import { ListUsersQueryDto, UserSortOption } from './dto/list-users-query.dto';

export type ParticipationStatusView = PaymentStatus | 'NONE';

export interface PublicParticipant {
  id: string;
  name: string;
  gamesCount: number;
  participationsCount: number;
  participationStatus: ParticipationStatusView;
  createdAt: Date;
}

export interface AdminUserSummary extends PublicParticipant {
  cpfMasked: string;
  role: Role;
  isActive: boolean;
}

export interface AdminUserDetail extends AdminUserSummary {
  updatedAt: Date;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  participations: Array<{
    id: string;
    targetContestNumber: number;
    amountCents: number;
    paymentStatus: PaymentStatus;
    aiGenerationStatus: string;
    createdAt: Date;
    paidAt: Date | null;
    games: Array<{
      id: string;
      numbers: number[];
      normalizedCombination: string;
      origin: string;
      algorithmVersion: string | null;
    }>;
  }>;
}

interface AdminUserRecord {
  id: string;
  name: string;
  cpfEncrypted: string;
  role: Role;
  isActive: boolean;
  createdAt: Date;
  _count: { games: number; participations: number };
  participations: Array<{ paymentStatus: PaymentStatus }>;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async listPublic(
    query: ListUsersQueryDto,
  ): Promise<PaginatedResult<PublicParticipant>> {
    const where: Prisma.UserWhereInput = {
      role: Role.USER,
      isActive: true,
    };

    if (query.search?.trim()) {
      where.name = { contains: query.search.trim(), mode: 'insensitive' };
    }

    const skip = (query.page - 1) * query.pageSize;

    const [total, users] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: this.userOrderBy(query.sort),
        skip,
        take: query.pageSize,
        select: {
          id: true,
          name: true,
          createdAt: true,
          _count: {
            select: {
              games: {
                where: {
                  deletedAt: null,
                  participation: { is: { cancelledAt: null } },
                },
              },
              participations: true,
            },
          },
          participations: {
            select: { paymentStatus: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      }),
    ]);

    return {
      data: users.map((user) => ({
        id: user.id,
        name: user.name,
        gamesCount: user._count.games,
        participationsCount: user._count.participations,
        participationStatus: user.participations[0]?.paymentStatus ?? 'NONE',
        createdAt: user.createdAt,
      })),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async getMe(userId: string): Promise<PublicParticipant> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        createdAt: true,
        _count: {
            select: {
              games: {
                where: {
                  deletedAt: null,
                  participation: { is: { cancelledAt: null } },
                },
              },
              participations: true,
            },
          },
        participations: {
          select: { paymentStatus: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Usuario nao encontrado',
      });
    }

    return {
      id: user.id,
      name: user.name,
      gamesCount: user._count.games,
      participationsCount: user._count.participations,
      participationStatus: user.participations[0]?.paymentStatus ?? 'NONE',
      createdAt: user.createdAt,
    };
  }

  async listAdmin(
    query: ListUsersQueryDto,
  ): Promise<PaginatedResult<AdminUserSummary>> {
    const where = this.buildAdminWhere(query);
    const skip = (query.page - 1) * query.pageSize;

    const [total, users] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: this.userOrderBy(query.sort),
        skip,
        take: query.pageSize,
        select: {
          id: true,
          name: true,
          cpfEncrypted: true,
          role: true,
          isActive: true,
          createdAt: true,
          _count: {
            select: {
              games: {
                where: {
                  deletedAt: null,
                  participation: { is: { cancelledAt: null } },
                },
              },
              participations: true,
            },
          },
          participations: {
            select: { paymentStatus: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      }),
    ]);

    return {
      data: users.map((user) => this.toAdminSummary(user)),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async getAdminDetail(id: string): Promise<AdminUserDetail> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        cpfEncrypted: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        _count: {
            select: {
              games: {
                where: {
                  deletedAt: null,
                  participation: { is: { cancelledAt: null } },
                },
              },
              participations: true,
            },
          },
        participations: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            targetContestNumber: true,
            amountCents: true,
            paymentStatus: true,
            aiGenerationStatus: true,
            createdAt: true,
            paidAt: true,
            games: {
              where: { deletedAt: null },
              select: {
                id: true,
                numbers: true,
                normalizedCombination: true,
                origin: true,
                algorithmVersion: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Usuario nao encontrado',
      });
    }

    return {
      ...this.toAdminSummary(user),
      updatedAt: user.updatedAt,
      failedLoginAttempts: user.failedLoginAttempts,
      lockedUntil: user.lockedUntil,
      participations: user.participations.map((participation) => ({
        ...participation,
        aiGenerationStatus: participation.aiGenerationStatus.toString(),
      })),
    };
  }

  async updateStatus(
    actor: AuthenticatedUser,
    id: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<AdminUserSummary> {
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id },
          select: { id: true, role: true, isActive: true },
        });

        if (!target) {
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'Usuario nao encontrado',
          });
        }

        if (!isActive) {
          if (target.id === actor.id) {
            throw new BadRequestException({
              code: 'CANNOT_DEACTIVATE_SELF',
              message: 'Nao e possivel desativar a propria conta',
            });
          }

          if (target.isActive && target.role === Role.ADMIN) {
            const activeAdmins = await tx.user.count({
              where: { role: Role.ADMIN, isActive: true },
            });
            if (activeAdmins <= 1) {
              throw new BadRequestException({
                code: 'LAST_ADMIN',
                message: 'Nao e possivel desativar o ultimo administrador ativo',
              });
            }
          }
        }

        return tx.user.update({
          where: { id },
          data: { isActive },
          select: {
            id: true,
            name: true,
            cpfEncrypted: true,
            role: true,
            isActive: true,
            createdAt: true,
            _count: {
            select: {
              games: {
                where: {
                  deletedAt: null,
                  participation: { is: { cancelledAt: null } },
                },
              },
              participations: true,
            },
          },
            participations: {
              select: { paymentStatus: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await this.audit.log({
      userId: actor.id,
      action: 'USER_STATUS_CHANGED',
      entity: 'User',
      entityId: id,
      metadata: { isActive },
      ...meta,
    });

    return this.toAdminSummary(updated);
  }

  async updateRole(
    actor: AuthenticatedUser,
    id: string,
    role: Role,
    meta: RequestMeta,
  ): Promise<AdminUserSummary> {
    const updated = await this.prisma.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id },
          select: { id: true, role: true, isActive: true },
        });

        if (!target) {
          throw new NotFoundException({
            code: 'USER_NOT_FOUND',
            message: 'Usuario nao encontrado',
          });
        }

        if (target.id === actor.id) {
          throw new BadRequestException({
            code: 'CANNOT_CHANGE_OWN_ROLE',
            message: 'Nao e possivel alterar o proprio perfil',
          });
        }

        if (
          target.isActive &&
          target.role === Role.ADMIN &&
          role === Role.USER
        ) {
          const activeAdmins = await tx.user.count({
            where: { role: Role.ADMIN, isActive: true },
          });
          if (activeAdmins <= 1) {
            throw new BadRequestException({
              code: 'LAST_ADMIN',
              message: 'Nao e possivel remover o ultimo administrador ativo',
            });
          }
        }

        return tx.user.update({
          where: { id },
          data: { role },
          select: {
            id: true,
            name: true,
            cpfEncrypted: true,
            role: true,
            isActive: true,
            createdAt: true,
            _count: {
            select: {
              games: {
                where: {
                  deletedAt: null,
                  participation: { is: { cancelledAt: null } },
                },
              },
              participations: true,
            },
          },
            participations: {
              select: { paymentStatus: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await this.audit.log({
      userId: actor.id,
      action: 'USER_ROLE_CHANGED',
      entity: 'User',
      entityId: id,
      metadata: { role },
      ...meta,
    });

    return this.toAdminSummary(updated);
  }

  private buildAdminWhere(query: ListUsersQueryDto): Prisma.UserWhereInput {
    const where: Prisma.UserWhereInput = {};

    if (query.search?.trim()) {
      where.name = { contains: query.search.trim(), mode: 'insensitive' };
    }
    if (query.role) {
      where.role = query.role;
    }
    if (typeof query.isActive === 'boolean') {
      where.isActive = query.isActive;
    }

    return where;
  }

  private userOrderBy(
    sort: UserSortOption,
  ): Prisma.UserOrderByWithRelationInput {
    const [field, direction] = sort.split(':');
    const order: Prisma.SortOrder = direction === 'asc' ? 'asc' : 'desc';
    return field === 'name' ? { name: order } : { createdAt: order };
  }

  private toAdminSummary(user: AdminUserRecord): AdminUserSummary {
    return {
      id: user.id,
      name: user.name,
      cpfMasked: this.maskStoredCpf(user.cpfEncrypted),
      role: user.role,
      isActive: user.isActive,
      gamesCount: user._count.games,
      participationsCount: user._count.participations,
      participationStatus: user.participations[0]?.paymentStatus ?? 'NONE',
      createdAt: user.createdAt,
    };
  }

  private maskStoredCpf(cpfEncrypted: string): string {
    try {
      return maskCpf(decryptCpf(cpfEncrypted, this.cpfEncKey));
    } catch {
      return '***.***.***-**';
    }
  }

  private get cpfEncKey(): string {
    return this.config.getOrThrow<string>('CPF_ENC_KEY');
  }
}
