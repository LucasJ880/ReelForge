# 一条片只付一次钱

> 2027-01-02 照现在的代码重写。原来那一版讲的是 2026 年上半年的派发函数，里面说的「两个请求同时进来会重复扣费」早已补上。

目标：商家点一次「出片」「重试」或「重拍这一段」，最多在供应商那边建一条任务、扣一次额度；
连点两下、两个窗口同时点、定时任务正好也在跑、提交到一半断线，都一样。

## 提交只有一个口子

所有付钱的提交都走 `submitClaimedJob`（`src/lib/services/video-service.ts`）：首派、重试、重拍一段、系统自动重投。
它只接**已经认领**的任务行：行上是 `SUBMITTING` 加这一次的幂等键 `providerRequestKey`（`<任务 id>:attempt:<第几次>`），
同一把键也作为 `Idempotency-Key` 发给供应商。想加一条新的提交路径，就先认领、再交给它，别自己调供应商。

## 三道关

| 关 | 在哪 | 管什么 |
|---|---|---|
| 请求 | `claimVideoDispatchRequest`（`video-dispatch-idempotency.ts`），表 `VideoDispatchRequest` 的唯一键「账号 + 幂等键」 | 同一把 `Idempotency-Key` 的第二次请求并进第一次，不再派发、不再扣额度；同一份故事板也只派发一次 |
| 首派 | `dispatchMultiSegmentGeneration` | 这条片已经有在做的、正在提交的、或「提交确认未知」的任务，就只对账、不再建新的 |
| 重试 | `retryFailedVideoJob` → `claimFailedJobForRetry` | 先问供应商上一次到底怎样了：做完了就直接用，还在做就接回来，问不到就原样不动；确认失败才认领。认领是带条件的更新，两个人同时点只有一个认领得到 |

## 说不准的时候不再付

- 提交出去、没收到答复（`SUBMISSION_ACK_UNKNOWN`）：不许重试，等对账。对账怎么判、什么时候会用同一把键重投，
  见 CLAUDE.md §4.5 的 `SUBMIT_ACK_RECONCILE`。
- 查不到状态不算失败；放弃跟踪的片子还会继续找 72 小时（`rescueAbandonedJobs`）。
- 关键的几次写库隔着重试（`retry-write.ts`）。任务号实在没写进去，轮询会按留下的记录把片子接回来。

## 额度

扣一次、退一次。退款时打标（`quotaRefundedAt`）、减用量、写流水在同一个可串行化事务里，标过的不会再退（`quota-refund-service.ts`）；
重试时把退过的那一笔补扣回来，没退过的不扣。

## 看着它的测试

`film-submit-end-to-end`、`film-submit-races`、`video-dispatch-idempotency`、`direct-dispatch-quota-compensation`、
`submit-ack-reconcile`、`submit-ack-reconcile-video-service`、`render-retry-segment-redo`。

供应商收到同一把幂等键会不会真的只建一条任务，还没有真机证据。
