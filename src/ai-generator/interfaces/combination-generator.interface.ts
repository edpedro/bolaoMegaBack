export interface GeneratedCombination {
  numbers: number[];
  algorithmVersion: string;
}

export interface CombinationGenerator {
  generate(): Promise<GeneratedCombination>;
}
