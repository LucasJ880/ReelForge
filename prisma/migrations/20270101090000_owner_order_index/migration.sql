-- 每个打开着的页面每 30 秒问一次「我的片子怎么样了」，以前每问一次都把整张订单表读一遍。
-- 只加一个索引，不改数据，可重复执行。建索引时会挡住订单表的写入：四万单实测不到 0.1 秒；拿不到锁就快速失败。
SET lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS "DeliveryOrder_createdById_createdAt_idx" ON "DeliveryOrder"("createdById", "createdAt" DESC);
