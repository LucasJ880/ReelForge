"use client";

import { useState } from "react";
import type { CustomerVideoDispatchResponse } from "@/lib/api/customer-video-dispatch";
import { shouldResetDispatchAttempt } from "@/lib/api/customer-video-dispatch-recovery";
import { deviceStorage } from "@/lib/create/device-storage";
import { requestFilm } from "@/lib/create/round-request";
import { attemptFor, loadStoredAttempt, persistStoredAttempt, type StoredAttempt } from "@/lib/create/stored-attempt";
import type { OwnedUnifiedVideoGenerationRequest } from "@/types/video-generation";

/** 还没等到答复的那一次提交出片，按账号和脚本分开存 */
const FILM_ATTEMPT = "aivora.dispatch-attempt.v2";

const storageKey = (userId: string, runId: string) => `${FILM_ATTEMPT}:${userId}:${runId}`;

/** 这份脚本上次提交出片、没等到答复就离开了的那一次。 */
export function storedFilmOrder(userId: string, runId: string): StoredAttempt | null {
  return loadStoredAttempt(deviceStorage(), storageKey(userId, runId));
}

export function forgetFilmOrder(userId: string, runId: string): void {
  persistStoredAttempt(deviceStorage(), storageKey(userId, runId), null);
}

/** 提交出片。连点、断线重交用的都是同一把键：只会做一条。 */
export function useFilmOrder(userId: string) {
  /// 提交时网断了，正在等它恢复
  const [lost, setLost] = useState(false);
  return {
    lost,
    /** 开拍的前一半（选定画面）断了网也用这一句：没等到答复报 true，等到了报 false */
    onConnection: setLost,
    async submit(runId: string, request: OwnedUnifiedVideoGenerationRequest): Promise<CustomerVideoDispatchResponse> {
      const key = storageKey(userId, runId);
      const body = JSON.stringify({ request, storyboardRunId: runId });
      const attempt = attemptFor(loadStoredAttempt(deviceStorage(), key), body);
      persistStoredAttempt(deviceStorage(), key, attempt);
      setLost(false);
      const payload = await requestFilm<CustomerVideoDispatchResponse>({ key: attempt.key, body, onConnection: setLost });
      if (!payload.ok && shouldResetDispatchAttempt(payload)) persistStoredAttempt(deviceStorage(), key, null);
      return payload;
    },
  };
}
