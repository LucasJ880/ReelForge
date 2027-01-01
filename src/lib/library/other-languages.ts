import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

/// 加拿大的两种官方语言：同一家店两边的顾客都有，做完一条，另一种语言再来一条是很自然的下一步
const OFFICIAL_LANGUAGES = ["en-CA", "fr-CA"] as const satisfies readonly SpokenLanguage[];

export type OfficialLanguage = (typeof OFFICIAL_LANGUAGES)[number];

/** 这条片还能换成哪种官方语言再做一条：英语片给法语，法语片给英语，中文片两种都给。 */
export function otherOfficialLanguages(spoken: SpokenLanguage): OfficialLanguage[] {
  return OFFICIAL_LANGUAGES.filter((language) => language !== spoken);
}

/** 回创作页：照片和描述都带过去，台词语言已经换成这一种。 */
export function otherLanguageHref(orderId: string, language: OfficialLanguage): string {
  return `/app/create?retry=${encodeURIComponent(orderId)}&lang=${language}`;
}
