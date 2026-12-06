-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GameOrigin" AS ENUM ('USER', 'AI');

-- CreateEnum
CREATE TYPE "AiGenerationStatus" AS ENUM ('NOT_STARTED', 'PENDING', 'PROCESSING', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cpfHash" TEXT NOT NULL,
    "cpfEncrypted" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "role" "Role" NOT NULL DEFAULT 'USER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgent" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bolao_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "currentContestNumber" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "bolao_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetContestNumber" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL DEFAULT 1200,
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "aiGenerationStatus" "AiGenerationStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "paidAt" TIMESTAMP(3),
    "paidByAdminId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "participations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "games" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "participationId" TEXT NOT NULL,
    "numbers" INTEGER[],
    "normalizedCombination" TEXT NOT NULL,
    "origin" "GameOrigin" NOT NULL,
    "algorithmVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "games_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "pixKey" TEXT NOT NULL,
    "receiverName" TEXT NOT NULL,
    "receiverCity" TEXT NOT NULL,
    "qrCodeImage" TEXT,
    "pixCopyPaste" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL DEFAULT 1200,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "payment_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mega_sena_contests" (
    "id" TEXT NOT NULL,
    "contestNumber" INTEGER NOT NULL,
    "drawDate" TIMESTAMP(3) NOT NULL,
    "numbers" INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mega_sena_contests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_results" (
    "id" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "hits" INTEGER NOT NULL,
    "hitNumbers" INTEGER[],
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_statistics" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "totalFrequency" INTEGER NOT NULL DEFAULT 0,
    "frequencyPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastAppearance" TIMESTAMP(3),
    "lastContestNumber" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "number_statistics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_cpfHash_key" ON "users"("cpfHash");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_isActive_idx" ON "users"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_tokens_userId_idx" ON "refresh_tokens"("userId");

-- CreateIndex
CREATE INDEX "participations_userId_createdAt_idx" ON "participations"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "participations_paymentStatus_createdAt_idx" ON "participations"("paymentStatus", "createdAt");

-- CreateIndex
CREATE INDEX "participations_targetContestNumber_idx" ON "participations"("targetContestNumber");

-- CreateIndex
CREATE UNIQUE INDEX "games_normalizedCombination_key" ON "games"("normalizedCombination");

-- CreateIndex
CREATE INDEX "games_userId_idx" ON "games"("userId");

-- CreateIndex
CREATE INDEX "games_origin_idx" ON "games"("origin");

-- CreateIndex
CREATE UNIQUE INDEX "games_participationId_origin_key" ON "games"("participationId", "origin");

-- CreateIndex
CREATE UNIQUE INDEX "mega_sena_contests_contestNumber_key" ON "mega_sena_contests"("contestNumber");

-- CreateIndex
CREATE INDEX "mega_sena_contests_drawDate_idx" ON "mega_sena_contests"("drawDate");

-- CreateIndex
CREATE INDEX "game_results_contestId_hits_idx" ON "game_results"("contestId", "hits");

-- CreateIndex
CREATE UNIQUE INDEX "game_results_gameId_contestId_key" ON "game_results"("gameId", "contestId");

-- CreateIndex
CREATE UNIQUE INDEX "number_statistics_number_key" ON "number_statistics"("number");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entityId_idx" ON "audit_logs"("entity", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participations" ADD CONSTRAINT "participations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participations" ADD CONSTRAINT "participations_paidByAdminId_fkey" FOREIGN KEY ("paidByAdminId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "games" ADD CONSTRAINT "games_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "games" ADD CONSTRAINT "games_participationId_fkey" FOREIGN KEY ("participationId") REFERENCES "participations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_results" ADD CONSTRAINT "game_results_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "games"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_results" ADD CONSTRAINT "game_results_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "mega_sena_contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Regras de dominio da Mega-Sena: exatamente 6 dezenas, distintas, entre 1 e 60, ordenadas
CREATE FUNCTION is_valid_megasena(nums int[]) RETURNS boolean AS $$
  SELECT array_length(nums, 1) = 6
     AND (SELECT count(DISTINCT x) FROM unnest(nums) AS x) = 6
     AND (SELECT bool_and(x BETWEEN 1 AND 60) FROM unnest(nums) AS x)
     AND nums = (SELECT array_agg(x ORDER BY x) FROM unnest(nums) AS x);
$$ LANGUAGE sql IMMUTABLE;

ALTER TABLE "games"
  ADD CONSTRAINT "games_numbers_valid" CHECK (is_valid_megasena("numbers"));

ALTER TABLE "mega_sena_contests"
  ADD CONSTRAINT "mega_sena_contests_numbers_valid" CHECK (is_valid_megasena("numbers"));

ALTER TABLE "participations"
  ADD CONSTRAINT "participations_amount_positive" CHECK ("amountCents" > 0);

ALTER TABLE "participations"
  ADD CONSTRAINT "participations_target_contest_positive" CHECK ("targetContestNumber" > 0);

ALTER TABLE "payment_settings"
  ADD CONSTRAINT "payment_settings_amount_positive" CHECK ("amountCents" > 0);

ALTER TABLE "game_results"
  ADD CONSTRAINT "game_results_hits_range" CHECK ("hits" BETWEEN 0 AND 6);

ALTER TABLE "mega_sena_contests"
  ADD CONSTRAINT "mega_sena_contests_contest_number_positive" CHECK ("contestNumber" > 0);

ALTER TABLE "bolao_settings"
  ADD CONSTRAINT "bolao_settings_current_contest_positive" CHECK ("currentContestNumber" IS NULL OR "currentContestNumber" > 0);
