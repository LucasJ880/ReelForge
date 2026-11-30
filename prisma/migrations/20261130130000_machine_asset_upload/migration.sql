-- 机器上传素材的幂等记录（POST /api/machine/assets）。只加表，不改不删既有数据，不加外键。
-- 拿不到锁就快速失败，不在高峰排队阻塞线上查询。
SET lock_timeout = '5s';

CREATE TABLE "MachineAssetUpload" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "assetId" TEXT,
  "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MachineAssetUpload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MachineAssetUpload_userId_idempotencyKey_key" ON "MachineAssetUpload"("userId", "idempotencyKey");
