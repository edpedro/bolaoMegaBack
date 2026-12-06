import { ContestStatus, GameOrigin } from '@prisma/client';
import { PaginationMeta } from '../common/pagination';
import { ResultLabel } from '../common/utils/result.util';

export interface ContestView {
  id: string;
  contestNumber: number;
  drawDate: Date;
  numbers: number[];
  prizeEstimated: string;
  status: string;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  resultsCount: number;
}

export interface ResultsSummary {
  checkedGames: number;
  byHits: Record<string, number>;
  quadra: number;
  quina: number;
  sena: number;
}

export interface ContestCheckResult {
  contest: ContestView;
  checkedGames: number;
  resultsSummary: ResultsSummary;
}

export interface ContestDeletionResult {
  id: string;
  contestNumber: number;
  status: ContestStatus;
  removedResults: number;
  deletedAt: Date;
}

export interface ContestResultView {
  gameId: string;
  participationId: string;
  participant: { id: string; name: string };
  origin: GameOrigin;
  numbers: number[];
  normalizedCombination: string;
  hits: number;
  hitNumbers: number[];
  resultLabel: ResultLabel;
  checkedAt: Date;
}

export interface ContestResultsView {
  contest: ContestView;
  summary: ResultsSummary;
  data: ContestResultView[];
  meta: PaginationMeta;
}
