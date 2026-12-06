import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  detectImportFormat,
  ImportFormat,
  parseImportPayload,
} from './import/mega-sena-import.parser';
import { MegaSenaFetcher, MegaSenaSourceError } from './import/mega-sena.fetcher';

export type ImportSource = 'upload' | 'url';

export interface MegaSenaImportSummary {
  source: ImportSource;
  totalRecords: number;
  imported: number;
  updated: number;
  duplicates: number;
  errors: string[];
  importedContests: number[];
}

@Injectable()
export class MegaSenaImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fetcher: MegaSenaFetcher,
  ) {}

  async importFromFile(
    file: Express.Multer.File | undefined,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<MegaSenaImportSummary> {
    if (!file?.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'MEGA_SENA_FILE_REQUIRED',
        message: 'Envie um arquivo JSON ou CSV com os concursos',
      });
    }

    const content = file.buffer.toString('utf8');
    const format = detectImportFormat(
      file.originalname,
      file.mimetype,
      content,
    );

    return this.persist(content, format, 'upload', actor, meta);
  }

  async importFromUrl(
    sourceUrl: string,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<MegaSenaImportSummary> {
    let fetched;
    try {
      fetched = await this.fetcher.fetch(sourceUrl);
    } catch (error) {
      if (error instanceof MegaSenaSourceError) {
        throw new BadRequestException({
          code: 'MEGA_SENA_SOURCE_ERROR',
          message: error.message,
        });
      }
      throw error;
    }

    const format = detectImportFormat(
      fetched.filename,
      undefined,
      fetched.content,
    );

    return this.persist(fetched.content, format, 'url', actor, meta);
  }

  private async persist(
    content: string,
    format: ImportFormat,
    source: ImportSource,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<MegaSenaImportSummary> {
    const parsed = parseImportPayload(content, format);

    if (parsed.records.length === 0) {
      throw new BadRequestException({
        code: 'MEGA_SENA_IMPORT_EMPTY',
        message: 'Nenhum concurso valido encontrado no conteudo enviado',
        details: parsed.errors.slice(0, 50),
      });
    }

    let imported = 0;
    let updated = 0;
    const importedContests: number[] = [];

    await this.prisma.$transaction(
      async (tx) => {
        for (const record of parsed.records) {
          const existing = await tx.megaSenaContest.findUnique({
            where: { contestNumber: record.contestNumber },
            select: { id: true },
          });

          await tx.megaSenaContest.upsert({
            where: { contestNumber: record.contestNumber },
            create: {
              contestNumber: record.contestNumber,
              drawDate: record.drawDate,
              numbers: record.numbers,
            },
            update: {
              drawDate: record.drawDate,
              numbers: record.numbers,
            },
          });

          if (existing) {
            updated += 1;
          } else {
            imported += 1;
          }
          importedContests.push(record.contestNumber);
        }
      },
      { timeout: 30000 },
    );

    const summary: MegaSenaImportSummary = {
      source,
      totalRecords: parsed.records.length + parsed.duplicates,
      imported,
      updated,
      duplicates: parsed.duplicates,
      errors: parsed.errors.slice(0, 50),
      importedContests: importedContests.sort((a, b) => a - b),
    };

    await this.audit.log({
      userId: actor.id,
      action: 'MEGA_SENA_IMPORTED',
      entity: 'MegaSenaContest',
      metadata: {
        source,
        imported,
        updated,
        duplicates: parsed.duplicates,
        invalid: parsed.errors.length,
      },
      ...meta,
    });

    return summary;
  }
}
