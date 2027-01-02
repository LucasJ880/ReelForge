import { CAPABILITY_KEYS, type PublicCapability } from "@/lib/capabilities/registry";

/** 现在影响商家的那几项：暂停的在前，不稳定的在后；同档按注册表顺序。 */
export function troubledCapabilities(items: readonly PublicCapability[]): PublicCapability[] {
  const order = (item: PublicCapability) => (item.status === "unavailable" ? 0 : 1) * CAPABILITY_KEYS.length + CAPABILITY_KEYS.indexOf(item.key);
  return items.filter((item) => item.status === "unavailable" || item.status === "degraded").sort((a, b) => order(a) - order(b));
}
