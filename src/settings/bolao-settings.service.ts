import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AuthenticatedUser,
  RequestMeta,
} from '../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateBolaoSettingsDto } from './dto/update-bolao-settings.dto';

export interface BolaoSettingsView {
  currentContestNumber: number | null;
  updatedAt: Date | null;
  updatedById: string | null;
}

@Injectable()
export class BolaoSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getSettings(): Promise<BolaoSettingsView> {
    const settings = await this.prisma.bolaoSettings.findUnique({
      where: { id: 'singleton' },
    });

    return {
      currentContestNumber: settings?.currentContestNumber ?? null,
      updatedAt: settings?.updatedAt ?? null,
      updatedById: settings?.updatedById ?? null,
    };
  }

  async update(
    actor: AuthenticatedUser,
    dto: UpdateBolaoSettingsDto,
    meta: RequestMeta,
  ): Promise<BolaoSettingsView> {
    const settings = await this.prisma.bolaoSettings.upsert({
      where: { id: 'singleton' },
      update: {
        currentContestNumber: dto.currentContestNumber,
        updatedById: actor.id,
      },
      create: {
        id: 'singleton',
        currentContestNumber: dto.currentContestNumber,
        updatedById: actor.id,
      },
    });

    await this.audit.log({
      userId: actor.id,
      action: 'BOLAO_SETTINGS_UPDATED',
      entity: 'BolaoSettings',
      entityId: settings.id,
      metadata: { currentContestNumber: settings.currentContestNumber },
      ...meta,
    });

    return {
      currentContestNumber: settings.currentContestNumber,
      updatedAt: settings.updatedAt,
      updatedById: settings.updatedById,
    };
  }
}
