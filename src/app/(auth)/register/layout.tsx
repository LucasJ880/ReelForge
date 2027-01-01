import type { Metadata } from "next";
import { getAuthCopy } from "@/i18n/auth-copy";
import { getServerLocale } from "@/i18n/server";

/// 页面本身是客户端组件，标签页标题放在这一层
export async function generateMetadata(): Promise<Metadata> {
  return { title: getAuthCopy(await getServerLocale()).registerTab };
}

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
