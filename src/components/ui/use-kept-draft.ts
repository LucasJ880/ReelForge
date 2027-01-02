import { useCallback, useEffect, useRef } from "react";

const PREFIX = "aivora:draft:";

/**
 * 打到一半的字记在这个标签页里：换语言会把整页重新打开，回来字还在。
 * value 一变就存；页面打开时有存着的，交给 restore 放回去。事办成了调返回的那个函数，把它忘掉。
 * 只记在这个标签页（sessionStorage），关掉就没了。密码不要交给它。
 */
export function useKeptDraft<T>(key: string, value: T, restore: (saved: T) => void): () => void {
  const name = PREFIX + key;
  const serialized = JSON.stringify(value);
  const opened = useRef(false);
  useEffect(() => {
    try {
      if (!opened.current) {
        opened.current = true;
        const saved = window.sessionStorage.getItem(name);
        if (saved) return restore(JSON.parse(saved) as T);
      }
      window.sessionStorage.setItem(name, serialized);
    } catch {
      /* 存不了（隐私模式、存满了）就不记 */
    }
    /// restore 每次渲染都是新的函数，只在打开时用一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, serialized]);
  return useCallback(() => {
    try {
      window.sessionStorage.removeItem(name);
    } catch {
      /* 同上 */
    }
  }, [name]);
}
