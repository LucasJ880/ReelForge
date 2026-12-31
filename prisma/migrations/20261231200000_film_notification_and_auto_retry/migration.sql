-- 三张独立的新表：供应商提交历史（失败退点后自动再提交一次要用）、成片邮件、账号设置。
-- 只加表和索引，不改不删既有数据，不加外键：表还没建时这三件事各自是空操作，出片照常。
-- 拿不到锁就快速失败，不在高峰排队阻塞线上查询。
SET lock_timeout = '5s';

CREATE TABLE "VideoJobAttempt" (
  "id" TEXT NOT NULL,
  "videoJobId" TEXT NOT NULL,
  "attempt" INTEGER NOT NULL,
  "provider" TEXT NOT NULL,
  "externalJobId" TEXT,
  "providerRequestKey" TEXT,
  "rawStatus" TEXT,
  "points" INTEGER,
  "submittedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "VideoJobAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VideoJobAttempt_videoJobId_attempt_key" ON "VideoJobAttempt"("videoJobId", "attempt");
CREATE INDEX "VideoJobAttempt_provider_endedAt_idx" ON "VideoJobAttempt"("provider", "endedAt" DESC);

CREATE TABLE "VideoNotification" (
  "id" TEXT NOT NULL,
  "videoBriefId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "round" INTEGER NOT NULL DEFAULT 0,
  "state" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "VideoNotification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VideoNotification_videoBriefId_kind_round_key" ON "VideoNotification"("videoBriefId", "kind", "round");
CREATE INDEX "VideoNotification_state_nextAttemptAt_idx" ON "VideoNotification"("state", "nextAttemptAt");
CREATE INDEX "VideoNotification_userId_createdAt_idx" ON "VideoNotification"("userId", "createdAt" DESC);

CREATE TABLE "AccountSetting" (
  "userId" TEXT NOT NULL,
  "locale" TEXT,
  "filmEmailsOff" BOOLEAN NOT NULL DEFAULT false,
  "sessionsValidAfter" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AccountSetting_pkey" PRIMARY KEY ("userId")
);
