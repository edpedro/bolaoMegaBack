export type ResultLabel = 'QUADRA' | 'QUINA' | 'SENA' | null;

export function getResultLabel(hits: number): ResultLabel {
  if (hits === 4) return 'QUADRA';
  if (hits === 5) return 'QUINA';
  if (hits === 6) return 'SENA';
  return null;
}
