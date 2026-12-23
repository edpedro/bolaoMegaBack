import { HttpStatus } from '@nestjs/common';
import { GameOrigin, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ConfigService } from '@nestjs/config';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

const ADMIN: AuthenticatedUser = {
  id: 'admin-1',
  name: 'Admin',
  role: Role.ADMIN,
  isActive: true,
};

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const NOW = new Date('2026-12-10T12:00:00.000Z');

interface PrismaMock {
  user: {
    findUnique: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
  };
  game: {
    findFirst: jest.Mock;
    deleteMany: jest.Mock;
  };
  $transaction: jest.Mock;
}

function createPrismaMock(): PrismaMock {
  const prisma: PrismaMock = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    game: {
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  prisma.$transaction.mockImplementation(
    (arg: unknown): Promise<unknown> => {
      if (typeof arg === 'function') {
        return (arg as (tx: PrismaMock) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    },
  );

  return prisma;
}

describe('UsersService.releaseManualGame', () => {
  let prisma: PrismaMock;
  let audit: { log: jest.Mock };
  let service: UsersService;

  beforeEach(() => {
    prisma = createPrismaMock();
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new UsersService(
      prisma as unknown as PrismaService,
      { getOrThrow: jest.fn() } as unknown as ConfigService,
      audit as unknown as AuditService,
    );
  });

  it('recusa liberar usuario que ja possui jogo manual ativo', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      manualGameCreatedAt: NOW,
      aiGameGeneratedAt: NOW,
    });
    prisma.game.findFirst.mockResolvedValue({ id: 'manual-active' });

    await expect(
      service.releaseManualGame(ADMIN, 'user-1', META),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: { code: 'MANUAL_GAME_ALREADY_EXISTS' },
    });

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.game.deleteMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('libera o manual removendo apenas jogos manuais ja excluidos', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      manualGameCreatedAt: NOW,
      aiGameGeneratedAt: NOW,
    });
    prisma.game.findFirst.mockResolvedValue(null);
    prisma.game.deleteMany.mockResolvedValue({ count: 1 });
    prisma.user.update.mockResolvedValue({
      id: 'user-1',
      manualGameCreatedAt: null,
      aiGameGeneratedAt: NOW,
    });

    const result = await service.releaseManualGame(ADMIN, 'user-1', META);

    expect(prisma.game.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        origin: GameOrigin.USER,
        deletedAt: { not: null },
      },
    });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: { manualGameCreatedAt: null },
      }),
    );
    expect(result).toMatchObject({
      userId: 'user-1',
      alreadyReleased: false,
      removedDeletedManualGames: 1,
      manualGameCreatedAt: null,
      aiGameGeneratedAt: NOW,
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_MANUAL_GAME_RELEASED',
        entityId: 'user-1',
      }),
    );
  });

  it('e idempotente quando o usuario ja esta liberado', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      manualGameCreatedAt: null,
      aiGameGeneratedAt: NOW,
    });
    prisma.game.findFirst.mockResolvedValue(null);
    prisma.game.deleteMany.mockResolvedValue({ count: 0 });

    const result = await service.releaseManualGame(ADMIN, 'user-1', META);

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      alreadyReleased: true,
      removedDeletedManualGames: 0,
    });
  });

  it('retorna 404 quando o usuario nao existe', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(
      service.releaseManualGame(ADMIN, 'missing', META),
    ).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
      response: { code: 'USER_NOT_FOUND' },
    });

    expect(prisma.game.findFirst).not.toHaveBeenCalled();
  });
});
