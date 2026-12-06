import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { BolaoSettingsService } from './bolao-settings.service';

const ADMIN: AuthenticatedUser = {
  id: 'admin-1',
  name: 'Admin',
  role: Role.ADMIN,
  isActive: true,
};

const META: RequestMeta = { ip: '127.0.0.1', userAgent: 'jest' };
const NOW = new Date('2026-12-03T18:00:00.000Z');

describe('BolaoSettingsService', () => {
  let prisma: { bolaoSettings: { findUnique: jest.Mock; upsert: jest.Mock } };
  let audit: { log: jest.Mock };
  let service: BolaoSettingsService;

  beforeEach(() => {
    prisma = {
      bolaoSettings: { findUnique: jest.fn(), upsert: jest.fn() },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new BolaoSettingsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
  });

  it('retorna concurso nao configurado quando o singleton nao existe', async () => {
    prisma.bolaoSettings.findUnique.mockResolvedValue(null);

    const result = await service.getSettings();

    expect(result).toEqual({
      currentContestNumber: null,
      updatedAt: null,
      updatedById: null,
    });
  });

  it('atualiza o concurso alvo e audita', async () => {
    prisma.bolaoSettings.upsert.mockResolvedValue({
      id: 'singleton',
      currentContestNumber: 2951,
      updatedAt: NOW,
      updatedById: ADMIN.id,
    });

    const result = await service.update(
      ADMIN,
      { currentContestNumber: 2951 },
      META,
    );

    expect(prisma.bolaoSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          currentContestNumber: 2951,
          updatedById: ADMIN.id,
        }),
      }),
    );
    expect(result.currentContestNumber).toBe(2951);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'BOLAO_SETTINGS_UPDATED' }),
    );
  });
});
