import { HttpStatus } from '@nestjs/common';
import {
  AiGenerationStatus,
  GameOrigin,
  PaymentStatus,
  Role,
} from '@prisma/client';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { GamesService } from './games.service';

const OWNER: AuthenticatedUser = {
  id: 'user-1',
  name: 'Maria',
  role: Role.USER,
  isActive: true,
};

const OTHER: AuthenticatedUser = {
  id: 'user-2',
  name: 'Joao',
  role: Role.USER,
  isActive: true,
};

const NOW = new Date('2026-12-03T18:00:00.000Z');

interface PrismaMock {
  game: {
    findMany: jest.Mock;
    count: jest.Mock;
    findUnique: jest.Mock;
    findFirst: jest.Mock;
  };
  $transaction: jest.Mock;
}

function createPrismaMock(): PrismaMock {
  const prisma: PrismaMock = {
    game: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  prisma.$transaction.mockImplementation(
    (arg: unknown): Promise<unknown> => Promise.all(arg as Promise<unknown>[]),
  );

  return prisma;
}

function gameRecord(paymentStatus: PaymentStatus = PaymentStatus.PAID) {
  return {
    id: 'game-1',
    userId: OWNER.id,
    participationId: 'participation-1',
    numbers: [5, 10, 23, 33, 42, 53],
    normalizedCombination: '05-10-23-33-42-53',
    origin: GameOrigin.USER,
    algorithmVersion: null,
    createdAt: NOW,
    participation: {
      id: 'participation-1',
      userId: OWNER.id,
      targetContestNumber: 2950,
      amountCents: 1200,
      paymentStatus,
      aiGenerationStatus: AiGenerationStatus.DONE,
      paidAt: NOW,
      cancelledAt: null,
      user: { id: OWNER.id, name: OWNER.name },
      games: [
        {
          id: 'game-1',
          numbers: [5, 10, 23, 33, 42, 53],
          normalizedCombination: '05-10-23-33-42-53',
          origin: GameOrigin.USER,
          algorithmVersion: null,
          createdAt: NOW,
        },
        {
          id: 'game-2',
          numbers: [2, 14, 25, 31, 45, 59],
          normalizedCombination: '02-14-25-31-45-59',
          origin: GameOrigin.AI,
          algorithmVersion: 'stats-v1',
          createdAt: NOW,
        },
      ],
    },
    results: [
      {
        contestId: 'contest-1',
        hits: 5,
        hitNumbers: [5, 10, 23, 33, 42],
        checkedAt: NOW,
        contest: { contestNumber: 2950, status: 'FINALIZADO' },
      },
    ],
  };
}

describe('GamesService', () => {
  let prisma: PrismaMock;
  let audit: { log: jest.Mock };
  let service: GamesService;

  beforeEach(() => {
    prisma = createPrismaMock();
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new GamesService(
      prisma as unknown as PrismaService,
      audit as unknown as import('../audit/audit.service').AuditService,
    );
  });

  describe('listAll', () => {
    it('forca participacoes PAID e mapeia resultado do concurso alvo', async () => {
      prisma.game.count.mockResolvedValue(1);
      prisma.game.findMany.mockResolvedValue([gameRecord()]);

      const result = await service.listAll({
        page: 1,
        pageSize: 20,
        sort: 'createdAt:desc',
      });

      expect(prisma.game.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            deletedAt: null,
            participation: {
              is: expect.objectContaining({
                paymentStatus: PaymentStatus.PAID,
                cancelledAt: null,
              }) as unknown,
            },
          },
        }),
      );
      expect(result.data[0]).toMatchObject({
        id: 'game-1',
        participant: { id: OWNER.id, name: OWNER.name },
        hits: 5,
        hitNumbers: [5, 10, 23, 33, 42],
        resultLabel: 'QUINA',
        manualGame: { id: 'game-1' },
        aiGame: { id: 'game-2' },
      });
    });

    it('usa o resultado mais recente quando nao ha resultado do concurso alvo', async () => {
      const record = gameRecord();
      record.results = [
        {
          contestId: 'contest-2',
          hits: 6,
          hitNumbers: [1, 2, 3, 4, 5, 6],
          checkedAt: NOW,
          contest: { contestNumber: 31001, status: 'FINALIZADO' },
        },
      ];
      prisma.game.count.mockResolvedValue(1);
      prisma.game.findMany.mockResolvedValue([record]);

      const result = await service.listAll({
        page: 1,
        pageSize: 20,
        sort: 'createdAt:desc',
      });

      expect(result.data[0]).toMatchObject({
        hits: 6,
        hitNumbers: [1, 2, 3, 4, 5, 6],
        resultLabel: 'SENA',
        result: { contestNumber: 31001 },
      });
    });

    it('ignora resultados de concurso que nao esteja finalizado', async () => {
      const record = gameRecord();
      record.results = [
        {
          contestId: 'contest-2',
          hits: 6,
          hitNumbers: [1, 2, 3, 4, 5, 6],
          checkedAt: NOW,
          contest: { contestNumber: 31001, status: 'ABERTO' },
        },
      ];
      prisma.game.count.mockResolvedValue(1);
      prisma.game.findMany.mockResolvedValue([record]);

      const result = await service.listAll({
        page: 1,
        pageSize: 20,
        sort: 'createdAt:desc',
      });

      expect(result.data[0]).toMatchObject({
        hits: null,
        hitNumbers: [],
        resultLabel: null,
        result: null,
      });
    });

    it('retorna vazio quando o filtro de status nao e PAID', async () => {
      const result = await service.listAll({
        page: 1,
        pageSize: 20,
        paymentStatus: PaymentStatus.PENDING,
        sort: 'createdAt:desc',
      });

      expect(result.data).toEqual([]);
      expect(result.meta.total).toBe(0);
      expect(prisma.game.findMany).not.toHaveBeenCalled();
    });
  });

  describe('listMine', () => {
    it('filtra por concurso e origem do usuario autenticado', async () => {
      prisma.game.count.mockResolvedValue(1);
      prisma.game.findMany.mockResolvedValue([gameRecord()]);

      await service.listMine(OWNER.id, {
        page: 1,
        pageSize: 20,
        contestNumber: 2950,
        origin: GameOrigin.USER,
        sort: 'createdAt:desc',
      });

      expect(prisma.game.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: OWNER.id,
            deletedAt: null,
            origin: GameOrigin.USER,
            participation: { is: { targetContestNumber: 2950 } },
          },
        }),
      );
    });
  });

  describe('findOne', () => {
    it('esconde jogo pendente de outro usuario', async () => {
      prisma.game.findUnique.mockResolvedValue(
        gameRecord(PaymentStatus.PENDING),
      );

      await expect(service.findOne(OTHER, 'game-1')).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: { code: 'GAME_NOT_FOUND' },
      });
    });

    it('permite que o dono veja o proprio jogo pendente', async () => {
      prisma.game.findFirst.mockResolvedValue(
        gameRecord(PaymentStatus.PENDING),
      );

      const result = await service.findOne(OWNER, 'game-1');

      expect(result.id).toBe('game-1');
      expect(result.paymentStatus).toBe(PaymentStatus.PENDING);
    });
  });
});
