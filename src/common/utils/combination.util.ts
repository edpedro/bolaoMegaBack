export const COMBINATION_SIZE = 6;
export const MIN_COMBINATION_NUMBER = 1;
export const MAX_COMBINATION_NUMBER = 60;

export function sortNumbers(numbers: readonly number[]): number[] {
  return [...numbers].sort((a, b) => a - b);
}

export function isValidCombination(numbers: readonly number[]): boolean {
  if (!Array.isArray(numbers) || numbers.length !== COMBINATION_SIZE) {
    return false;
  }

  if (
    !numbers.every(
      (number) =>
        Number.isInteger(number) &&
        number >= MIN_COMBINATION_NUMBER &&
        number <= MAX_COMBINATION_NUMBER,
    )
  ) {
    return false;
  }

  return new Set(numbers).size === numbers.length;
}

export function normalizeCombination(numbers: readonly number[]): string {
  return sortNumbers(numbers)
    .map((number) => String(number).padStart(2, '0'))
    .join('-');
}
