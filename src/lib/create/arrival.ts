/**
 * 打开创作页的那一刻，听地址的，不听服务端带来的属性。
 *
 * 页面自己会改地址（脚本写好了带上 `?resume=`、自己开始写时拿掉 `go=1`），用的是 history.replaceState；
 * Next 却替每条历史记录留着当初的服务端属性。按「后退」回来，页面带着第一次的属性重新挂载，地址栏说的却是后来的事：
 * 照属性办，就会没人点也自己再写一份脚本（白用掉这个月的一份），或者脚本明明开着却给一张空表单。
 *
 * 纯函数：页面和测试用同一份。
 */

/**
 * 页面还没活过来的那几秒里，描述框已经在、也打得进字（慢手机上能有好几秒）。活过来之后要不要留着那些字：
 * 存着的草稿里有描述 → 草稿说了算；没有，而且框里的字和这个入口带来的不一样 → 留着（null = 没有要留的）。
 */
export function typedBeforeReady(box: { value: string | null; initialPrompt: string; draftPrompt: string | null }): string | null {
  if (box.draftPrompt?.trim() || box.value === null || box.value === box.initialPrompt) return null;
  return box.value;
}

/** 要接着做哪一份脚本：服务端点名的，或者地址里写着的。 */
export function wantedRun(resumeRunId: string | null, addressRunId: string | null): string | null {
  return resumeRunId ?? addressRunId;
}

/**
 * 到了要不要自己开始写脚本（从成片页「换一种语言 / 换个开头」过来）。
 * 只有地址里这会儿还写着 `go=1` 才开始；开始时页面把它从地址里拿掉，所以后退、刷新都不会再来一次。
 * 上次那一次可能还在写（`writing`）、或者点名要接着做一份脚本时不开始；别的等着的脚本不碍事。
 */
export function startsByItself(arrival: {
  /** 地址里现在写着 go=1 */
  addressSaysGo: boolean;
  /** 这次打开页面已经自己开始过了 */
  started: boolean;
  /** 回头看上次走到了哪里（lookBack 的 kind） */
  last: "filmed" | "writing" | "round" | "closed" | "nothing";
  /** 点名要接着做的那一份 */
  wanted: string | null;
  /** 表单填齐了，按钮按下去就是写脚本 */
  canWrite: boolean;
}): boolean {
  if (!arrival.addressSaysGo || arrival.started || arrival.wanted !== null || !arrival.canWrite) return false;
  return arrival.last === "nothing" || arrival.last === "round";
}
