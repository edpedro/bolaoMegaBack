import {
  isValidCombination,
  normalizeCombination,
  sortNumbers,
} from './combination.util';
import { getResultLabel } from './result.util';

describe('combination.util', () => {
  it('ordena sem alterar o array original', () => {
    const numbers = [53, 5, 42, 10, 33, 23];
    expect(sortNumbers(numbers)).toEqual([5, 10, 23, 33, 42, 53]);
    expect(numbers).toEqual([53, 5, 42, 10, 33, 23]);
  });

  it('normaliza a combinacao independentemente da ordem', () => {
    expect(normalizeCombination([53, 42, 33, 23, 10, 5])).toBe(
      '05-10-23-33-42-53',
    );
    expect(normalizeCombination([5, 10, 23, 33, 42, 53])).toBe(
      '05-10-23-33-42-53',
    );
  });

  it('valida quantidade, intervalo e unicidade', () => {
    expect(isValidCombination([5, 10, 23, 33, 42, 53])).toBe(true);
    expect(isValidCombination([1, 2, 3, 4, 5])).toBe(false);
    expect(isValidCombination([1, 2, 3, 4, 5, 6, 7])).toBe(false);
    expect(isValidCombination([0, 2, 3, 4, 5, 6])).toBe(false);
    expect(isValidCombination([1, 2, 3, 4, 5, 61])).toBe(false);
    expect(isValidCombination([1, 1, 2, 3, 4, 5])).toBe(false);
    expect(isValidCombination([1.5, 2, 3, 4, 5, 6])).toBe(false);
  });

  it('classifica os acertos', () => {
    expect(getResultLabel(3)).toBeNull();
    expect(getResultLabel(4)).toBe('QUADRA');
    expect(getResultLabel(5)).toBe('QUINA');
    expect(getResultLabel(6)).toBe('SENA');
  });
});
