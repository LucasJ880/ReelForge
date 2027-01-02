"use client";

import { useSyncExternalStore } from "react";
import { dayStamp } from "@/lib/library/library-view";

const noChanges = () => () => {};

/**
 * 下载下来的文件叫什么：名字、语言、片长是服务端定的（`stem`），哪一天做的在浏览器里按商家所在的时区接上——
 * 晚上九点做的片，服务端（UTC）会记成第二天。服务端先画的那一遍用 UTC，到了浏览器里换成本地的。
 */
export function useFileName(stem: string, madeAt: string): string {
  const zone = useSyncExternalStore(noChanges, () => "local" as const, () => "utc" as const);
  return `${stem}-${dayStamp(madeAt, zone)}`;
}
