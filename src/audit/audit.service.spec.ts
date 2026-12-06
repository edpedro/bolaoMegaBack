import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from './audit.service';

const NOW = new Date('2026-12-05T12:00:00.000Z');

describe('AuditService', () => {
  let prisma: {
    auditLog: { count: jest.Mock; findMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: AuditService;

  beforeEach(() => {
    prisma = {
      auditLog: { count: jest.fn(), findMany: jest.fn() },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (arg: unknown): Promise<unknown> => {
        if (typeof arg === 'function') {
          return (arg as (tx: unknown) => Promise<unknown>)(prisma);
        }
        return Promise.all(arg as Promise<unknown>[]);
      },
    );

    service = new AuditService(prisma as unknown as PrismaService);
  });

  it('lista auditoria com filtros, ordenacao e paginacao', async () => {
    prisma.auditLog.count.mockResolvedValue(1);
    prisma.auditLog.findMany.mockResolvedValue([
      {
        id: 'log-1',
        action: 'PAYMENT_CONFIRMED',
        entity: 'Participation',
        entityId: 'participation-1',
        userId: 'user-1',
        metadata: { note: 'confirmado' },
        ip: '127.0.0.1',
        userAgent: 'jest',
        createdAt: NOW,
        user: { id: 'user-1', name: 'Ana' },
      },
    ]);

    const from = new Date('2026-12-01T00:00:00.000Z');
    const to = new Date('2026-12-05T23:59:59.000Z');

    const result = await service.list({
      page: 2,
      pageSize: 10,
      action: 'PAYMENT_CONFIRMED',
      entity: 'Participation',
      entityId: 'participation-1',
      userId: 'user-1',
      from,
      to,
      sort: 'createdAt:asc',
    });

    expect(prisma.auditLog.findMany).toHaveBeenCalledWith({
      where: {
        action: 'PAYMENT_CONFIRMED',
        entity: 'Participation',
        entityId: 'participation-1',
        userId: 'user-1',
        createdAt: { gte: from, lte: to },
      },
      orderBy: { createdAt: 'asc' },
      skip: 10,
      take: 10,
      include: { user: { select: { id: true, name: true } } },
    });
    expect(result.meta).toEqual({
      page: 2,
      pageSize: 10,
      total: 1,
      totalPages: 1,
    });
    expect(result.data[0]).toEqual({
      id: 'log-1',
      action: 'PAYMENT_CONFIRMED',
      entity: 'Participation',
      entityId: 'participation-1',
      userId: 'user-1',
      user: { id: 'user-1', name: 'Ana' },
      metadata: { note: 'confirmado' },
      ip: '127.0.0.1',
      userAgent: 'jest',
      createdAt: NOW,
    });
  });

  it('rejeita intervalo de datas invertido', async () => {
    await expect(
      service.list({
        page: 1,
        pageSize: 20,
        from: new Date('2026-12-05T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
        sort: 'createdAt:desc',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('mapeia metadata ausente como null', async () => {
    prisma.auditLog.count.mockResolvedValue(1);
    prisma.auditLog.findMany.mockResolvedValue([
      {
        id: 'log-2',
        action: 'LOGOUT',
        entity: 'User',
        entityId: null,
        userId: null,
        metadata: null,
        ip: null,
        userAgent: null,
        createdAt: NOW,
        user: null,
      },
    ]);

    const result = await service.list({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });

    expect(result.data[0]).toMatchObject({
      metadata: null,
      user: null,
      entityId: null,
    });
  });
});
