import type { Dictionary } from "../types";

export const zhCN: Dictionary = {
  common: {
    close: "关闭",
    showPassword: "显示密码",
    hidePassword: "隐藏密码",
    notifications: "通知",
  },
  brand: {
    aiGenerateCta: "用 AI 生成 Logo",
  },
  logo: {
    title: "AI 生成 Logo",
    subtitle: "简单说说你的店，再挑一款最喜欢的。",
    form: {
      businessName: "品牌 / 业务名",
      industry: "所属行业",
      style: "风格偏好",
      colors: "偏好色（可选）",
      slogan: "Slogan（可选）",
      iconIdea: "图形 / 图标想法（可选）",
    },
    placeholder: {
      businessName: "例如：晨光烘焙",
      industry: "例如：面包和蛋糕",
      colors: "例如：奶油白 + 深棕",
      slogan: "例如：每天现烤",
      iconIdea: "例如：一圈麦穗围成太阳",
    },
    style: {
      modern: "现代",
      minimal: "极简",
      luxury: "奢华",
      playful: "活泼",
      tech: "科技",
      natural: "自然",
      local: "本地小店",
    },
    actions: {
      generate: "生成 Logo",
      regenerate: "再生成一组",
      select: "选择此款",
    },
    states: {
      generating: "正在生成 Logo…",
      failed: "生成失败，请重试。",
      mockNotice: "演示模式：这里显示的是占位 Logo。",
    },
    candidate: "候选 Logo {n}",
  },
  shell: {
    signOut: "退出登录",
    platformNav: {
      create: "新建视频",
      library: "成品库",
      products: "商品",
      brands: "品牌",
      leads: "询盘",
      guide: "使用指南",
    },
    platformShell: {
      primaryNav: "平台主导航",
      accountSignOut: "账号菜单",
    },
  },
  language: {
    switch: "切换语言",
  },
};
