-- 供应商账户余额采样：提交前、提交确认未知的对账时各记一次，用余额差判断超时的提交扣没扣点。
-- 只加表和索引，不改不删既有数据，不加外键：表还没建时采样是空操作，出片照常。
-- 拿不到锁就快速失败，不在高峰排队阻塞线上查询。
SET lock_timeout = '5s';

CREATE TABLE "ProviderBalanceSample" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  "takenAt" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "videoJobId" TEXT,
  "verdict" TEXT,
  "deltaPoints" INTEGER,
  "expectedPoints" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProviderBalanceSample_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProviderBalanceSample_videoJobId_reason_key" ON "ProviderBalanceSample"("videoJobId", "reason");
CREATE INDEX "ProviderBalanceSample_provider_takenAt_idx" ON "ProviderBalanceSample"("provider", "takenAt");
