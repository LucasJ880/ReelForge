import type { Dictionary } from "../types";

export const enUS: Dictionary = {
  common: {
    close: "Close",
    showPassword: "Show password",
    hidePassword: "Hide password",
    notifications: "Notifications",
  },
  brand: {
    aiGenerateCta: "Make one with AI",
  },
  logo: {
    title: "Make a logo with AI",
    subtitle: "Tell us a little about your business, then choose the logo you like best.",
    form: {
      businessName: "Business name",
      industry: "What you sell",
      style: "Style",
      colors: "Colours (optional)",
      slogan: "Slogan (optional)",
      iconIdea: "Idea for the symbol (optional)",
    },
    placeholder: {
      businessName: "e.g. Harbourside Candles",
      industry: "e.g. candles and home scents",
      colors: "e.g. cream and dark green",
      slogan: "e.g. Poured by hand in Halifax",
      iconIdea: "e.g. a flame inside a drop of wax",
    },
    style: {
      modern: "Modern",
      minimal: "Minimal",
      luxury: "High-end",
      playful: "Playful",
      tech: "Tech",
      natural: "Natural",
      local: "Neighbourhood shop",
    },
    actions: {
      generate: "Make logos",
      regenerate: "Make new ones",
      select: "Use this logo",
    },
    states: {
      generating: "Making logos…",
      failed: "The logo couldn’t be made. Please try again.",
      mockNotice: "Demo mode: these logos are placeholders.",
    },
    candidate: "Logo {n}",
  },
  shell: {
    signOut: "Sign out",
    platformNav: {
      create: "New video",
      library: "Library",
      products: "Products",
      brands: "Brand",
      leads: "Inquiries",
      guide: "Guide",
    },
    platformShell: {
      primaryNav: "Main navigation",
      accountSignOut: "Account menu",
    },
  },
  language: {
    switch: "Change language",
  },
};
