-- 机器开拍（autoStart）的自动推进与完成回调。只加表和索引，不改不删既有数据，不加外键：
-- 表还没建时只有机器开拍不可用，普通机器任务和创作台照常。
-- 拿不到锁就快速失败，不在高峰排队阻塞线上查询。
SET lock_timeout = '5s';

CREATE TABLE "MachineVideoAutomation" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'QUEUED',
  "styleTemplateId" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3),
  "leaseUntil" TIMESTAMP(3),
  "failureCode" TEXT,
  "failureMessage" TEXT,
  "failureRetryable" BOOLEAN,
  "failureAction" TEXT,
  "weeklyWindowKey" TEXT,
  "weeklySlotReleased" BOOLEAN NOT NULL DEFAULT false,
  "callbackState" TEXT,
  "callbackAttempts" INTEGER NOT NULL DEFAULT 0,
  "callbackNextAt" TIMESTAMP(3),
  "callbackDeliveredAt" TIMESTAMP(3),
  "callbackLastStatus" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MachineVideoAutomation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MachineVideoAutomation_taskId_key" ON "MachineVideoAutomation"("taskId");
CREATE INDEX "MachineVideoAutomation_state_nextAttemptAt_idx" ON "MachineVideoAutomation"("state", "nextAttemptAt");
CREATE INDEX "MachineVideoAutomation_userId_createdAt_idx" ON "MachineVideoAutomation"("userId", "createdAt" DESC);
