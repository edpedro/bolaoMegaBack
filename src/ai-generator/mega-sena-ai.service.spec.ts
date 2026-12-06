import { ConfigService } from '@nestjs/config';
import { ContestInput } from '../statistics/statistics.calculator';
import { StatisticsService } from '../statistics/statistics.service';
import {
  AI_ALGORITHM_VERSION,
  MegaSenaAiService,
} from './mega-sena-ai.service';

function buildContests(total: number): ContestInput[] {
  return Array.from({ length: total }, (_, index) => {
    const base = ((index * 6) % 55) + 1;
    return {
      contestNumber: index + 1,
      drawDate: new Date(Date.UTC(2026, 0, index + 1)),
      numbers: [base, base + 1, base + 2, base + 3, base + 4, base + 5],
    };
  });
}

function createService(contests: ContestInput[], minHistory = '10') {
  const statistics = {
    loadContests: jest.fn().mockResolvedValue(contests),
    configuredWindows: [20, 50, 100],
  };
  const config = {
    get: jest.fn((key: string, fallback?: string) =>
      key === 'AI_MIN_HISTORY_CONTESTS' ? minHistory : fallback,
    ),
  };

  return new MegaSenaAiService(
    statistics as unknown as StatisticsService,
    config as unknown as ConfigService,
  );
}

describe('MegaSenaAiService', () => {
  it('retorna combinacao aleatoria quando o historico e insuficiente', async () => {
    const service = createService(buildContests(5), '10');

    const result = await service.generate();

    expect(result.algorithmVersion).toBe('random-v1');
    expect(result.numbers).toHaveLength(6);
    expect(new Set(result.numbers).size).toBe(6);
    expect([...result.numbers].sort((a, b) => a - b)).toEqual(result.numbers);
    for (const number of result.numbers) {
      expect(number).toBeGreaterThanOrEqual(1);
      expect(number).toBeLessThanOrEqual(60);
    }
  });

  it('gera combinacoes validas e equilibradas', async () => {
    const service = createService(buildContests(60));

    for (let round = 0; round < 100; round += 1) {
      const result = await service.generate();

      expect(result.algorithmVersion).toBe(AI_ALGORITHM_VERSION);
      expect(result.numbers).toHaveLength(6);
      expect(new Set(result.numbers).size).toBe(6);

      const sorted = [...result.numbers].sort((a, b) => a - b);
      expect(result.numbers).toEqual(sorted);

      for (const number of result.numbers) {
        expect(number).toBeGreaterThanOrEqual(1);
        expect(number).toBeLessThanOrEqual(60);
      }

      const even = result.numbers.filter((number) => number % 2 === 0).length;
      expect(even).toBeGreaterThanOrEqual(2);
      expect(even).toBeLessThanOrEqual(4);

      const low = result.numbers.filter((number) => number <= 30).length;
      expect(low).toBeGreaterThanOrEqual(2);
      expect(low).toBeLessThanOrEqual(4);

      const decades = new Map<number, number>();
      for (const number of result.numbers) {
        const decade = Math.floor((number - 1) / 10);
        decades.set(decade, (decades.get(decade) ?? 0) + 1);
      }
      for (const count of decades.values()) {
        expect(count).toBeLessThanOrEqual(2);
      }
    }
  });
});
