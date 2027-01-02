import type { Metadata, Viewport } from "next";
import { Archivo, Noto_Sans_SC } from "next/font/google";
import { getServerSession } from "next-auth";
import { Toaster } from "@/components/ui/sonner";
import { ContactProvider } from "@/components/providers/contact-provider";
import { AuthProvider } from "@/components/providers/session-provider";
import { StuckPageNudge } from "@/components/providers/stuck-page-nudge";
import { I18nProvider } from "@/i18n/I18nProvider";
import { LOCALE_TAG } from "@/i18n/config";
import { getPublicAddress, getServerLocale } from "@/i18n/server";
import { authOptions } from "@/lib/auth";
import { contactEmail } from "@/lib/config/contact";
import { siteMetadata } from "@/lib/site-metadata";
import "./globals.css";

// 英文和法文
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  display: "swap",
});

// 中文：next/font 按 unicode-range 分片，用到哪些字下哪些
const notoSansSC = Noto_Sans_SC({
  variable: "--font-noto-sans-sc",
  subsets: ["latin"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const [locale, address] = await Promise.all([getServerLocale(), getPublicAddress()]);
  return siteMetadata(locale, address);
}

/// 画面铺到刘海和底部那道横条底下；让开它们的留白由 globals.css 和壳层用 env(safe-area-inset-*) 给
export const viewport: Viewport = { viewportFit: "cover" };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, locale] = await Promise.all([
    getServerSession(authOptions),
    getServerLocale(),
  ]);

  return (
    <html
      lang={LOCALE_TAG[locale].html}
      className={`${archivo.variable} ${notoSansSC.variable} h-full`}
    >
      <body className="h-full antialiased">
        <AuthProvider session={session}>
          <I18nProvider initialLocale={locale}>
            <ContactProvider email={contactEmail()}>
              <StuckPageNudge />
              {children}
              {/* 「做好了 / 没做成」那两条会停 20 秒：放在顶上正中，不盖住页面右上角的按钮；手机上让开标识和头像那一行 */}
              <Toaster richColors position="top-center" mobileOffset={{ top: "3.75rem" }} />
            </ContactProvider>
          </I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
