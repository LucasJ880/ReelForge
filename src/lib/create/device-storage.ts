/**
 * 这台设备的存储（localStorage）。浏览器禁用了网站数据时，光是去取它就会抛错；有的 App 里自带的浏览器给的是 null。
 * 两种都换成一份只活在这次打开页面期间的替身：调用方照常读写，页面照常能用，只是关掉就没了。
 */
export type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const remembered = new Map<string, string>();

const IN_MEMORY: DeviceStorage = {
  getItem: (key) => remembered.get(key) ?? null,
  setItem: (key, value) => void remembered.set(key, value),
  removeItem: (key) => void remembered.delete(key),
};

export function deviceStorage(): DeviceStorage {
  try {
    return window.localStorage ?? IN_MEMORY;
  } catch {
    return IN_MEMORY;
  }
}
