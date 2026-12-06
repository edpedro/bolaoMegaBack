-- CreateEnum
CREATE TYPE "ContestStatus" AS ENUM ('ABERTO', 'FINALIZADO', 'CANCELADO');

-- AlterTable
ALTER TABLE "mega_sena_contests" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "prizeEstimated" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "status" "ContestStatus" NOT NULL DEFAULT 'ABERTO';

-- CreateIndex
CREATE INDEX "mega_sena_contests_status_idx" ON "mega_sena_contests"("status");

-- AddForeignKey
ALTER TABLE "mega_sena_contests" ADD CONSTRAINT "mega_sena_contests_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
