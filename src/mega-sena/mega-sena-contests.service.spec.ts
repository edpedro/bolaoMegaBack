import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { StatisticsService } from '../statistics/statistics.service';
import { MegaSenaContestsService } from './mega-sena-contests.service';
import { MegaSenaResultsService } from './mega-sena-results.service';
import { ContestCheckResult } from './mega-sena.types';

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const ACTOR = { id: 'admin-1' } as AuthenticatedUser;
const NOW = new Date('2026-12-05T12:00:00.000Z');

const CONTEST_RECORD = {
  id: 'contest-1',
  contestNumber: 2950,
  drawDate: new Date('2026-12-05T00:00:00.000Z'),
  numbers: [1, 2, 3, 4, 5, 6],
  prizeEstimated: 10000000n,
  status: 'FINALIZADO',
  createdById: 'admin-1',
  createdAt: NOW,
  updatedAt: NOW,
  _count: { results: 2 },
};

const CHECK: ContestCheckResult = {
  contest: {
    id: 'contest-1',
    contestNumber: 2950,
    drawDate: CONTEST_RECORD.drawDate,
    numbers: CONTEST_RECORD.numbers,
    prizeEstimated: CONTEST_RECORD.prizeEstimated.toString(),
    status: CONTEST_RECORD.status,
    createdById: CONTEST_RECORD.createdById,
    createdAt: NOW,
    updatedAt: NOW,
    resultsCount: 2,
  },
  checkedGames: 2,
  resultsSummary: {
    checkedGames: 2,
    byHits: { '0': 0, '1': 0, '2': 0, '3': 0, '4': 1, '5': 0, '6': 1 },
    quadra: 1,
    quina: 0,
    sena: 1,
  },
};

describe('MegaSenaContestsService', () => {
  let prisma: {
    megaSenaContest: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      count: jest.Mock;
      findMany: jest.Mock;
      delete: jest.Mock;
    };
    gameResult: { deleteMany: jest.Mock };
    auditLog: { create: jest.Mock };
    $transaction: jest.Mock;
  };
  let audit: { log: jest.Mock };
  let results: { checkContest: jest.Mock };
  let statistics: { refreshNumberStatistics: jest.Mock };
  let service: MegaSenaContestsService;

  beforeEach(() => {
    prisma = {
      megaSenaContest: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
        delete: jest.fn(),
      },
      gameResult: { deleteMany: jest.fn() },
      auditLog: { create: jest.fn() },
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

    audit = { log: jest.fn().mockResolvedValue(undefined) };
    results = { checkContest: jest.fn().mockResolvedValue(CHECK) };
    statistics = {
      refreshNumberStatistics: jest.fn().mockResolvedValue(undefined),
    };

    service = new MegaSenaContestsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      results as unknown as MegaSenaResultsService,
      statistics as unknown as StatisticsService,
    );
  });
  it('cadastra concurso, audita, confere e atualiza estatisticas', async () => {
    prisma.megaSenaContest.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValue({
        ...CONTEST_RECORD,
        status: 'ABERTO',
      });
    prisma.megaSenaContest.create.mockResolvedValue({
      id: 'contest-1',
      contestNumber: 2950,
      drawDate: CONTEST_RECORD.drawDate,
      numbers: [1, 2, 3, 4, 5, 6],
      prizeEstimated: 100_000_000_000,
      status: 'ABERTO',
      createdById: ACTOR.id,
    });

    const result = await service.create(
      ACTOR,
      {
        contestNumber: 2950,
        drawDate: CONTEST_RECORD.drawDate,
        numbers: [6, 5, 4, 3, 2, 1],
      },
      META,
    );

    expect(prisma.megaSenaContest.create).toHaveBeenCalledWith({
      data: {
        contestNumber: 2950,
        drawDate: CONTEST_RECORD.drawDate,
        numbers: [1, 2, 3, 4, 5, 6],
        prizeEstimated: 100_000_000_000,
        status: 'ABERTO',
        createdById: ACTOR.id,
      },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CONTEST_CREATED' }),
    );
    expect(results.checkContest).not.toHaveBeenCalled();
    expect(statistics.refreshNumberStatistics).toHaveBeenCalled();

    expect(result.checkedGames).toBe(0);
    expect(result.resultsSummary.checkedGames).toBe(0);
  });

  it('rejeita concurso duplicado', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue({ id: 'existing' });

    await expect(
      service.create(
        ACTOR,
        {
          contestNumber: 2950,
          drawDate: CONTEST_RECORD.drawDate,
          numbers: [1, 2, 3, 4, 5, 6],
        },
        META,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejeita combinacao invalida', async () => {
    await expect(
      service.create(
        ACTOR,
        {
          contestNumber: 2951,
          drawDate: CONTEST_RECORD.drawDate,
          numbers: [1, 1, 2, 3, 4, 5],
        },
        META,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.megaSenaContest.create).not.toHaveBeenCalled();
  });

  it('corrige concurso com reason, audita e reconfere', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(CONTEST_RECORD);
    prisma.megaSenaContest.update.mockResolvedValue(CONTEST_RECORD);

    const result = await service.update(
      ACTOR,
      'contest-1',
      {
        numbers: [60, 50, 40, 30, 20, 10],
        reason: 'Correcao do resultado oficial',
      },
      META,
    );

    expect(prisma.megaSenaContest.update).toHaveBeenCalledWith({
      where: { id: 'contest-1' },
      data: { numbers: [10, 20, 30, 40, 50, 60] },
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CONTEST_UPDATED',
        metadata: expect.objectContaining({
          reason: 'Correcao do resultado oficial',
        }),
      }),
    );
    expect(results.checkContest).toHaveBeenCalledWith('contest-1');
    expect(result).toBe(CHECK);
  });

  it('remove conferencias ao reabrir concurso', async () => {
    prisma.megaSenaContest.findUnique
      .mockResolvedValueOnce(CONTEST_RECORD)
      .mockResolvedValueOnce({
        ...CONTEST_RECORD,
        status: 'ABERTO',
        _count: { results: 0 },
      });
    prisma.megaSenaContest.update.mockResolvedValue(CONTEST_RECORD);
    prisma.gameResult.deleteMany.mockResolvedValue({ count: 2 });

    const result = await service.update(
      ACTOR,
      'contest-1',
      { status: 'ABERTO', reason: 'Reabertura do concurso' },
      META,
    );

    expect(prisma.gameResult.deleteMany).toHaveBeenCalledWith({
      where: { contestId: 'contest-1' },
    });
    expect(results.checkContest).not.toHaveBeenCalled();
    expect(result.checkedGames).toBe(0);
  });

  it('retorna 404 ao corrigir concurso inexistente', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(null);

    await expect(
      service.update(
        ACTOR,
        'missing',
        { reason: 'Correcao oficial' },
        META,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reconfere concurso e audita', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue({
      id: 'contest-1',
      status: 'FINALIZADO',
    });

    const result = await service.recheck(ACTOR, 'contest-1', META);

    expect(results.checkContest).toHaveBeenCalledWith('contest-1');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CONTEST_RECHECKED' }),
    );
    expect(statistics.refreshNumberStatistics).toHaveBeenCalled();
    expect(result).toBe(CHECK);
  });

  it('retorna 404 ao reconferir concurso inexistente', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(null);

    await expect(
      service.recheck(ACTOR, 'missing', META),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejeita conferencia de concurso que nao esteja finalizado', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue({
      id: 'contest-1',
      status: 'ABERTO',
    });

    await expect(
      service.recheck(ACTOR, 'contest-1', META),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(results.checkContest).not.toHaveBeenCalled();
  });

  it('exclui concurso, remove conferencias e registra auditoria', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(CONTEST_RECORD);
    prisma.gameResult.deleteMany.mockResolvedValue({ count: 2 });
    prisma.megaSenaContest.delete.mockResolvedValue(CONTEST_RECORD);
    prisma.auditLog.create.mockResolvedValue({});

    const result = await service.remove(ACTOR, 'contest-1', META);

    expect(prisma.gameResult.deleteMany).toHaveBeenCalledWith({
      where: { contestId: 'contest-1' },
    });
    expect(prisma.megaSenaContest.delete).toHaveBeenCalledWith({
      where: { id: 'contest-1' },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: ACTOR.id,
        action: 'CONTEST_DELETED',
        entity: 'MegaSenaContest',
        entityId: 'contest-1',
        metadata: expect.objectContaining({
          contestNumber: 2950,
          status: 'FINALIZADO',
          removedResults: 2,
        }),
      }),
    });
    expect(result).toEqual({
      id: 'contest-1',
      contestNumber: 2950,
      status: 'FINALIZADO',
      removedResults: 2,
      deletedAt: expect.any(Date),
    });
  });

  it('exclui concurso sem conferencias sem chamar deleteMany', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue({
      ...CONTEST_RECORD,
      status: 'ABERTO',
      _count: { results: 0 },
    });
    prisma.megaSenaContest.delete.mockResolvedValue(CONTEST_RECORD);
    prisma.auditLog.create.mockResolvedValue({});

    const result = await service.remove(ACTOR, 'contest-1', META);

    expect(prisma.gameResult.deleteMany).not.toHaveBeenCalled();
    expect(result.removedResults).toBe(0);
  });

  it('retorna 404 ao excluir concurso inexistente', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValue(null);

    await expect(
      service.remove(ACTOR, 'missing', META),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.megaSenaContest.delete).not.toHaveBeenCalled();
  });

  it('lista concursos paginados', async () => {
    prisma.megaSenaContest.count.mockResolvedValue(2);
    prisma.megaSenaContest.findMany.mockResolvedValue([
      CONTEST_RECORD,
      { ...CONTEST_RECORD, id: 'contest-2', contestNumber: 2949 },
    ]);

    const result = await service.list({ page: 1, pageSize: 20 });

    expect(result.meta).toEqual({
      page: 1,
      pageSize: 20,
      total: 2,
      totalPages: 1,
    });
    expect(result.data).toHaveLength(2);
    expect(result.data[0].contestNumber).toBe(2950);
  });

  it('lista apenas o ultimo concurso quando latestOnly', async () => {
    prisma.megaSenaContest.findFirst.mockResolvedValue(CONTEST_RECORD);

    const result = await service.list({ page: 1, pageSize: 20, latestOnly: true });

    expect(result.data).toHaveLength(1);
    expect(result.meta).toEqual({
      page: 1,
      pageSize: 1,
      total: 1,
      totalPages: 1,
    });
  });

  it('retorna 404 quando nao ha concurso mais recente', async () => {
    prisma.megaSenaContest.findFirst.mockResolvedValue(null);

    await expect(service.latest()).rejects.toBeInstanceOf(NotFoundException);
  });

  it('detalha concurso existente e retorna 404 para inexistente', async () => {
    prisma.megaSenaContest.findUnique.mockResolvedValueOnce(CONTEST_RECORD);
    const view = await service.findOne('contest-1');
    expect(view.id).toBe('contest-1');

    prisma.megaSenaContest.findUnique.mockResolvedValueOnce(null);
    await expect(service.findOne('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
