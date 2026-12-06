import {
  calculateStatistics,
  ContestInput,
  resolveWindowSize,
} from './statistics.calculator';

const CONTESTS: ContestInput[] = [
  {
    contestNumber: 1,
    drawDate: new Date('2026-11-01T00:00:00.000Z'),
    numbers: [1, 2, 3, 4, 5, 6],
  },
  {
    contestNumber: 2,
    drawDate: new Date('2026-11-15T00:00:00.000Z'),
    numbers: [1, 7, 8, 9, 10, 11],
  },
  {
    contestNumber: 3,
    drawDate: new Date('2026-12-01T00:00:00.000Z'),
    numbers: [2, 12, 13, 14, 15, 16],
  },
];

describe('statistics.calculator', () => {
  it('resolve a janela limitando ao total de concursos', () => {
    expect(resolveWindowSize('all', 3)).toBe(3);
    expect(resolveWindowSize(2, 3)).toBe(2);
    expect(resolveWindowSize(50, 3)).toBe(3);
  });

  it('rejeita janela invalida', () => {
    expect(() => resolveWindowSize(0, 3)).toThrow(
      'Janela estatistica invalida',
    );
    expect(() => resolveWindowSize(-5, 3)).toThrow(
      'Janela estatistica invalida',
    );
  });

  it('calcula frequencias, ultima aparicao e distribuicoes', () => {
    const result = calculateStatistics(CONTESTS, 'all');

    expect(result.window).toBe('all');
    expect(result.contestsAnalyzed).toBe(3);
    expect(result.latestContestNumber).toBe(3);
    expect(result.totalNumbersDrawn).toBe(18);

    const number1 = result.numbers.find((item) => item.number === 1);
    expect(number1).toMatchObject({
      totalFrequency: 2,
      lastContestNumber: 2,
      drawsSinceLastAppearance: 1,
    });

    const number60 = result.numbers.find((item) => item.number === 60);
    expect(number60).toMatchObject({
      totalFrequency: 0,
      lastAppearance: null,
      lastContestNumber: null,
      drawsSinceLastAppearance: null,
    });

    expect(result.distributions.evenOdd).toMatchObject({ even: 9, odd: 9 });
    expect(result.distributions.lowHigh).toMatchObject({ low: 18, high: 0 });
    expect(result.distributions.byDecade['1-10']).toBe(12);
    expect(result.mostFrequent[0]).toMatchObject({ number: 1, frequency: 2 });
    expect(result.leastFrequent[0].frequency).toBe(0);
  });

  it('limita a analise aos ultimos N concursos', () => {
    const result = calculateStatistics(CONTESTS, 2);

    expect(result.window).toBe('2');
    expect(result.contestsAnalyzed).toBe(2);
    expect(result.latestContestNumber).toBe(3);

    const number1 = result.numbers.find((item) => item.number === 1);
    expect(number1?.totalFrequency).toBe(1);
    expect(number1?.lastContestNumber).toBe(2);

    const number6 = result.numbers.find((item) => item.number === 6);
    expect(number6?.totalFrequency).toBe(0);
    expect(number6?.lastContestNumber).toBe(1);
    expect(number6?.drawsSinceLastAppearance).toBe(2);
  });
});
