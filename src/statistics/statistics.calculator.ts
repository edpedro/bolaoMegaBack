export const MIN_NUMBER = 1;
export const MAX_NUMBER = 60;
export const NUMBERS_PER_CONTEST = 6;

export interface ContestInput {
  contestNumber: number;
  drawDate: Date;
  numbers: number[];
}

export interface FrequencyRank {
  number: number;
  frequency: number;
  percentage: number;
}

export interface NumberStatistic {
  number: number;
  totalFrequency: number;
  frequencyPercentage: number;
  lastAppearance: Date | null;
  lastContestNumber: number | null;
  drawsSinceLastAppearance: number | null;
}

export interface DistributionView {
  evenOdd: {
    even: number;
    odd: number;
    evenPercentage: number;
    oddPercentage: number;
  };
  lowHigh: {
    low: number;
    high: number;
    lowPercentage: number;
    highPercentage: number;
  };
  byDecade: Record<string, number>;
}

export interface StatisticsResult {
  window: string;
  contestsAnalyzed: number;
  latestContestNumber: number | null;
  totalNumbersDrawn: number;
  generatedAt: Date;
  mostFrequent: FrequencyRank[];
  leastFrequent: FrequencyRank[];
  numbers: NumberStatistic[];
  distributions: DistributionView;
}

export type StatisticsWindow = 'all' | number;

const DECADE_RANGES = [
  '1-10',
  '11-20',
  '21-30',
  '31-40',
  '41-50',
  '51-60',
] as const;

const RANKING_SIZE = 10;

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function percentage(part: number, total: number): number {
  return total === 0 ? 0 : round((part / total) * 100);
}

function decadeOf(number: number): string {
  const index = Math.floor((number - 1) / 10);
  return DECADE_RANGES[index];
}

export function resolveWindowSize(
  window: StatisticsWindow,
  totalContests: number,
): number {
  if (window === 'all') {
    return totalContests;
  }
  if (!Number.isInteger(window) || window <= 0) {
    throw new Error('Janela estatistica invalida');
  }
  return Math.min(window, totalContests);
}

export function calculateStatistics(
  contests: readonly ContestInput[],
  window: StatisticsWindow,
): StatisticsResult {
  const ordered = [...contests].sort(
    (a, b) => b.contestNumber - a.contestNumber,
  );

  const windowSize = resolveWindowSize(window, ordered.length);
  const analyzed = ordered.slice(0, windowSize);

  const latestContestNumber =
    ordered.length > 0 ? ordered[0].contestNumber : null;

  const frequency = new Map<number, number>();
  for (let number = MIN_NUMBER; number <= MAX_NUMBER; number += 1) {
    frequency.set(number, 0);
  }

  const lastContestByNumber = new Map<number, number>();
  const lastDateByNumber = new Map<number, Date>();

  for (const contest of analyzed) {
    for (const number of contest.numbers) {
      frequency.set(number, (frequency.get(number) ?? 0) + 1);
    }
  }

  for (const contest of ordered) {
    for (const number of contest.numbers) {
      const current = lastContestByNumber.get(number);
      if (current === undefined || contest.contestNumber > current) {
        lastContestByNumber.set(number, contest.contestNumber);
        lastDateByNumber.set(number, contest.drawDate);
      }
    }
  }

  const numbers: NumberStatistic[] = [];
  for (let number = MIN_NUMBER; number <= MAX_NUMBER; number += 1) {
    const totalFrequency = frequency.get(number) ?? 0;
    const lastContestNumber = lastContestByNumber.get(number) ?? null;

    numbers.push({
      number,
      totalFrequency,
      frequencyPercentage: percentage(totalFrequency, analyzed.length),
      lastAppearance: lastDateByNumber.get(number) ?? null,
      lastContestNumber,
      drawsSinceLastAppearance:
        latestContestNumber !== null && lastContestNumber !== null
          ? latestContestNumber - lastContestNumber
          : null,
    });
  }

  const rankings = numbers
    .map((item) => ({
      number: item.number,
      frequency: item.totalFrequency,
      percentage: item.frequencyPercentage,
    }))
    .sort((a, b) =>
      b.frequency === a.frequency
        ? a.number - b.number
        : b.frequency - a.frequency,
    );

  const mostFrequent = rankings.slice(0, RANKING_SIZE);
  const leastFrequent = [...rankings]
    .sort((a, b) =>
      a.frequency === b.frequency
        ? a.number - b.number
        : a.frequency - b.frequency,
    )
    .slice(0, RANKING_SIZE);

  let even = 0;
  let odd = 0;
  let low = 0;
  let high = 0;
  const byDecade: Record<string, number> = {};
  for (const range of DECADE_RANGES) {
    byDecade[range] = 0;
  }

  for (const contest of analyzed) {
    for (const number of contest.numbers) {
      if (number % 2 === 0) {
        even += 1;
      } else {
        odd += 1;
      }

      if (number <= 30) {
        low += 1;
      } else {
        high += 1;
      }

      byDecade[decadeOf(number)] += 1;
    }
  }

  const totalNumbersDrawn = analyzed.length * NUMBERS_PER_CONTEST;

  return {
    window: window === 'all' ? 'all' : String(windowSize),
    contestsAnalyzed: analyzed.length,
    latestContestNumber,
    totalNumbersDrawn,
    generatedAt: new Date(),
    mostFrequent,
    leastFrequent,
    numbers,
    distributions: {
      evenOdd: {
        even,
        odd,
        evenPercentage: percentage(even, totalNumbersDrawn),
        oddPercentage: percentage(odd, totalNumbersDrawn),
      },
      lowHigh: {
        low,
        high,
        lowPercentage: percentage(low, totalNumbersDrawn),
        highPercentage: percentage(high, totalNumbersDrawn),
      },
      byDecade,
    },
  };
}
