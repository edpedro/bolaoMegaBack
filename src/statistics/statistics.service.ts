import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import {
  calculateStatistics,
  ContestInput,
  StatisticsResult,
  StatisticsWindow,
} from './statistics.calculator';

export interface AdminStatisticsResult {
  generatedAt: Date;
  contestsAnalyzed: number;
  latestContestNumber: number | null;
  windows: Record<string, StatisticsResult>;
  numberDistribution: Array<{
    number: number;
    totalFrequency: number;
    frequencyPercentage: number;
    lastContestNumber: number | null;
    lastAppearance: Date | null;
  }>;
}

@Injectable()
export class StatisticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  get configuredWindows(): number[] {
    const raw = this.config.get<string>('STATS_WINDOWS', '20,50,100');
    const parsed = raw
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isInteger(value) && value > 0);

    return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => a - b) : [20, 50, 100];
  }

  async loadContests(): Promise<ContestInput[]> {
    return this.prisma.megaSenaContest.findMany({
      orderBy: { contestNumber: 'desc' },
      select: { contestNumber: true, drawDate: true, numbers: true },
    });
  }

  async getStatistics(windowInput: string): Promise<StatisticsResult> {
    const window = this.parseWindow(windowInput);
    const contests = await this.loadContests();
    return calculateStatistics(contests, window);
  }

  async getAdminStatistics(): Promise<AdminStatisticsResult> {
    const contests = await this.loadContests();
    const windows: Record<string, StatisticsResult> = {
      all: calculateStatistics(contests, 'all'),
    };

    for (const window of this.configuredWindows) {
      windows[String(window)] = calculateStatistics(contests, window);
    }

    const full = windows.all;

    return {
      generatedAt: new Date(),
      contestsAnalyzed: contests.length,
      latestContestNumber: full.latestContestNumber,
      windows,
      numberDistribution: full.numbers.map((item) => ({
        number: item.number,
        totalFrequency: item.totalFrequency,
        frequencyPercentage: item.frequencyPercentage,
        lastContestNumber: item.lastContestNumber,
        lastAppearance: item.lastAppearance,
      })),
    };
  }

  async refreshNumberStatistics(): Promise<StatisticsResult> {
    const contests = await this.loadContests();
    const full = calculateStatistics(contests, 'all');

    await this.prisma.$transaction(
      full.numbers.map((item) =>
        this.prisma.numberStatistics.upsert({
          where: { number: item.number },
          update: {
            totalFrequency: item.totalFrequency,
            frequencyPercentage: item.frequencyPercentage,
            lastAppearance: item.lastAppearance,
            lastContestNumber: item.lastContestNumber,
          },
          create: {
            number: item.number,
            totalFrequency: item.totalFrequency,
            frequencyPercentage: item.frequencyPercentage,
            lastAppearance: item.lastAppearance,
            lastContestNumber: item.lastContestNumber,
          },
        }),
      ),
    );

    return full;
  }

  private parseWindow(value: string): StatisticsWindow {
    if (value === 'all') {
      return 'all';
    }

    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new BadRequestException({
        code: 'INVALID_STATISTICS_WINDOW',
        message: 'Janela estatistica invalida. Use all, 20, 50 ou 100',
      });
    }

    return parsed;
  }
}
