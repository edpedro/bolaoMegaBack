import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomInt } from 'crypto';
import { sortNumbers } from '../common/utils/combination.util';
import {
  calculateStatistics,
  NumberStatistic,
} from '../statistics/statistics.calculator';
import { StatisticsService } from '../statistics/statistics.service';
import {
  CombinationGenerator,
  GeneratedCombination,
} from './interfaces/combination-generator.interface';

export const AI_ALGORITHM_VERSION = 'stats-v1';
export const AI_RANDOM_ALGORITHM_VERSION = 'random-v1';

const GROUP_SIZE = 20;
const INTERNAL_ATTEMPTS = 400;

const STRATEGIES: ReadonlyArray<readonly [number, number, number]> = [
  [2, 2, 2],
  [3, 2, 1],
  [2, 3, 1],
  [1, 3, 2],
  [3, 1, 2],
  [2, 1, 3],
  [1, 2, 3],
];

interface FrequencyGroups {
  high: number[];
  low: number[];
  middle: number[];
}

export class InsufficientHistoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InsufficientHistoryError';
  }
}

@Injectable()
export class MegaSenaAiService implements CombinationGenerator {
  constructor(
    private readonly statistics: StatisticsService,
    private readonly config: ConfigService,
  ) {}

  get minHistoryContests(): number {
    const parsed = Number(
      this.config.get<string>('AI_MIN_HISTORY_CONTESTS', '10'),
    );
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 10;
  }

  async generate(): Promise<GeneratedCombination> {
    const contests = await this.statistics.loadContests();
    const minimum = this.minHistoryContests;

    if (contests.length < minimum) {
      return this.generateRandom();
    }

    try {
      const window = this.pickWindow(contests.length);
      const statistics = calculateStatistics(contests, window);
      const groups = this.buildGroups(statistics.numbers);
      const candidate = this.buildBalancedCandidate(groups);

      return {
        numbers: sortNumbers(candidate),
        algorithmVersion: AI_ALGORITHM_VERSION,
      };
    } catch (error) {
      if (error instanceof InsufficientHistoryError) {
        return this.generateRandom();
      }
      throw error;
    }
  }

  private generateRandom(): GeneratedCombination {
    const available = Array.from({ length: 60 }, (_, index) => index + 1);
    const numbers: number[] = [];

    for (let index = 0; index < 6; index += 1) {
      const position = randomInt(available.length);
      numbers.push(available[position]);
      available.splice(position, 1);
    }

    return {
      numbers: sortNumbers(numbers),
      algorithmVersion: AI_RANDOM_ALGORITHM_VERSION,
    };
  }

  private pickWindow(totalContests: number): 'all' | number {
    const options: Array<'all' | number> = ['all'];
    for (const window of this.statistics.configuredWindows) {
      if (window <= totalContests) {
        options.push(window);
      }
    }

    return options[randomInt(options.length)];
  }

  private buildGroups(numbers: NumberStatistic[]): FrequencyGroups {
    const shuffled = this.shuffle(numbers);
    const ordered = shuffled.sort(
      (a, b) => b.totalFrequency - a.totalFrequency,
    );

    return {
      high: ordered.slice(0, GROUP_SIZE).map((item) => item.number),
      middle: ordered
        .slice(GROUP_SIZE, GROUP_SIZE * 2)
        .map((item) => item.number),
      low: ordered
        .slice(GROUP_SIZE * 2, GROUP_SIZE * 3)
        .map((item) => item.number),
    };
  }

  private buildBalancedCandidate(groups: FrequencyGroups): number[] {
    let fallback: number[] | null = null;

    for (let attempt = 0; attempt < INTERNAL_ATTEMPTS; attempt += 1) {
      const strategy = STRATEGIES[randomInt(STRATEGIES.length)];
      const [highCount, lowCount, middleCount] = strategy;

      const candidate = [
        ...this.pickDistinct(groups.high, highCount),
        ...this.pickDistinct(groups.low, lowCount),
        ...this.pickDistinct(groups.middle, middleCount),
      ];

      if (candidate.length !== 6 || new Set(candidate).size !== 6) {
        continue;
      }

      if (this.isBalanced(candidate)) {
        return candidate;
      }

      fallback = candidate;
    }

    if (fallback) {
      return fallback;
    }

    throw new InsufficientHistoryError(
      'Nao foi possivel montar uma combinacao equilibrada',
    );
  }

  private pickDistinct(pool: readonly number[], count: number): number[] {
    const available = [...pool];
    const picked: number[] = [];

    for (let index = 0; index < count; index += 1) {
      const position = randomInt(available.length);
      picked.push(available[position]);
      available.splice(position, 1);
    }

    return picked;
  }

  private isBalanced(numbers: readonly number[]): boolean {
    let even = 0;
    let low = 0;
    const decades = new Map<number, number>();

    for (const number of numbers) {
      if (number % 2 === 0) {
        even += 1;
      }
      if (number <= 30) {
        low += 1;
      }

      const decade = Math.floor((number - 1) / 10);
      const count = (decades.get(decade) ?? 0) + 1;
      if (count > 2) {
        return false;
      }
      decades.set(decade, count);
    }

    return even >= 2 && even <= 4 && low >= 2 && low <= 4;
  }

  private shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swap = randomInt(index + 1);
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }
    return copy;
  }
}
