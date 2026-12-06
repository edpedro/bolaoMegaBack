import { Prisma } from '@prisma/client';
import { ContestView } from './mega-sena.types';

export const CONTEST_INCLUDE = {
  _count: { select: { results: true } },
} satisfies Prisma.MegaSenaContestInclude;

export type ContestRecord = Prisma.MegaSenaContestGetPayload<{
  include: typeof CONTEST_INCLUDE;
}>;

export function toContestView(contest: ContestRecord): ContestView {
  return {
    id: contest.id,
    contestNumber: contest.contestNumber,
    drawDate: contest.drawDate,
    numbers: contest.numbers,
    prizeEstimated: contest.prizeEstimated.toString(),
    status: contest.status,
    createdById: contest.createdById,
    createdAt: contest.createdAt,
    updatedAt: contest.updatedAt,
    resultsCount: contest._count.results,
  };
}
