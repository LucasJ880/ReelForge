"use client";

import { createContext, useContext } from "react";
import { DEFAULT_CONTACT_EMAIL } from "@/lib/config/contact";

const ContactContext = createContext(DEFAULT_CONTACT_EMAIL);

/** 联系邮箱配在服务端的环境变量里，浏览器读不到：根布局取好放进来，只在浏览器里跑的错误页从这里拿。 */
export function ContactProvider({ email, children }: { email: string; children: React.ReactNode }) {
  return <ContactContext.Provider value={email}>{children}</ContactContext.Provider>;
}

export function useContactEmail(): string {
  return useContext(ContactContext);
}
