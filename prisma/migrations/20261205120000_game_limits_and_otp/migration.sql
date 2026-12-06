-- AlterTable: password opcional (login passa a ser por CPF + OTP)
ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- AlterTable: controle de limite/registro de jogos e OTP
ALTER TABLE "users"
    ADD COLUMN "manualGameCreatedAt" TIMESTAMP(3),
    ADD COLUMN "aiGameGeneratedAt" TIMESTAMP(3),
    ADD COLUMN "otpHash" TEXT,
    ADD COLUMN "otpExpiresAt" TIMESTAMP(3),
    ADD COLUMN "otpAttempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "otpRequestedAt" TIMESTAMP(3);

-- AlterTable: exclusao logica de jogos
ALTER TABLE "games" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Backfill: registra quando cada usuario criou o jogo manual e a IA
UPDATE "users" AS u
SET "manualGameCreatedAt" = sub."createdAt"
FROM (
    SELECT "userId", MIN("createdAt") AS "createdAt"
    FROM "games"
    WHERE "origin" = 'USER'
    GROUP BY "userId"
) AS sub
WHERE u."id" = sub."userId";

UPDATE "users" AS u
SET "aiGameGeneratedAt" = sub."createdAt"
FROM (
    SELECT "userId", MIN("createdAt") AS "createdAt"
    FROM "games"
    WHERE "origin" = 'AI'
    GROUP BY "userId"
) AS sub
WHERE u."id" = sub."userId";

-- Remove duplicatas historicas (mantem o jogo mais antigo por usuario/origem)
DELETE FROM "games" AS g
USING (
    SELECT "id",
           ROW_NUMBER() OVER (
               PARTITION BY "userId", "origin"
               ORDER BY "createdAt" ASC, "id" ASC
           ) AS rn
    FROM "games"
) AS ranked
WHERE g."id" = ranked."id" AND ranked.rn > 1;

-- CreateIndex
CREATE UNIQUE INDEX "games_userId_origin_key" ON "games"("userId", "origin");

-- CreateIndex
CREATE INDEX "games_deletedAt_idx" ON "games"("deletedAt");
