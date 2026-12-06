import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { MegaSenaFetcher } from './import/mega-sena.fetcher';
import { MegaSenaImportService } from './mega-sena-import.service';

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const ACTOR = { id: 'admin-1' } as AuthenticatedUser;

function buildFile(content: string, name = 'concursos.json'): Express.Multer.File {
  return {
    buffer: Buffer.from(content, 'utf8'),
    originalname: name,
    mimetype: 'application/json',
  } as Express.Multer.File;
}

describe('MegaSenaImportService', () => {
  let prisma: {
    megaSenaContest: { findUnique: jest.Mock; upsert: jest.Mock };
    $transaction: jest.Mock;
  };
  let audit: { log: jest.Mock };
  let fetcher: { fetch: jest.Mock };
  let service: MegaSenaImportService;

  beforeEach(() => {
    prisma = {
      megaSenaContest: {
        findUnique: jest.fn(),
        upsert: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      async (
        arg: unknown,
        _options?: unknown,
      ): Promise<unknown> => {
        if (typeof arg === 'function') {
          return (arg as (tx: unknown) => Promise<unknown>)(prisma);
        }
        return Promise.all(arg as Promise<unknown>[]);
      },
    );

    audit = { log: jest.fn().mockResolvedValue(undefined) };
    fetcher = { fetch: jest.fn() };

    service = new MegaSenaImportService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      fetcher as unknown as MegaSenaFetcher,
    );
  });

  it('importa concursos de um arquivo JSON contando novos e atualizados', async () => {
    prisma.megaSenaContest.findUnique
      .mockResolvedValueOnce({ id: 'existing' })
      .mockResolvedValueOnce(null);

    const content = JSON.stringify([
      {
        contestNumber: 1,
        drawDate: '2026-12-01',
        numbers: [1, 2, 3, 4, 5, 6],
      },
      {
        contestNumber: 2,
        drawDate: '2026-12-02',
        numbers: [7, 8, 9, 10, 11, 12],
      },
    ]);

    const summary = await service.importFromFile(buildFile(content), ACTOR, META);

    expect(summary).toMatchObject({
      source: 'upload',
      totalRecords: 2,
      imported: 1,
      updated: 1,
      duplicates: 0,
      importedContests: [1, 2],
    });
    expect(prisma.megaSenaContest.upsert).toHaveBeenCalledTimes(2);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MEGA_SENA_IMPORTED' }),
    );
  });

  it('rejeita arquivo sem conteudo', async () => {
    await expect(
      service.importFromFile(undefined, ACTOR, META),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejeita conteudo sem concursos validos', async () => {
    const content = JSON.stringify([
      {
        contestNumber: 1,
        drawDate: '2026-12-01',
        numbers: [1, 1, 2, 3, 4, 5],
      },
    ]);

    await expect(
      service.importFromFile(buildFile(content), ACTOR, META),
    ).rejects.toMatchObject({
      response: { code: 'MEGA_SENA_IMPORT_EMPTY' },
    });
  });

  it('importa concursos a partir de uma URL permitida', async () => {
    fetcher.fetch.mockResolvedValue({
      filename: 'concursos.csv',
      content: 'contestNumber,drawDate,numbers\n3,2026-12-03,"1,2,3,4,5,6"',
    });
    prisma.megaSenaContest.findUnique.mockResolvedValue(null);

    const summary = await service.importFromUrl(
      'https://example.com/concursos.csv',
      ACTOR,
      META,
    );

    expect(fetcher.fetch).toHaveBeenCalledWith(
      'https://example.com/concursos.csv',
    );
    expect(summary).toMatchObject({
      source: 'url',
      imported: 1,
      updated: 0,
      importedContests: [3],
    });
  });
});
