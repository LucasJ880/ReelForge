/** 字典的形状：三种语言各一份，少一个键就编译不过。 */
export type Dictionary = {
  common: {
    close: string;
    showPassword: string;
    hidePassword: string;
    /** 读屏的地标清单里，提示那一块的名字 */
    notifications: string;
  };
  brand: {
    aiGenerateCta: string;
  };
  logo: {
    title: string;
    subtitle: string;
    form: {
      businessName: string;
      industry: string;
      style: string;
      colors: string;
      slogan: string;
      iconIdea: string;
    };
    /** 输入框里的例子：各用一家当地的小店 */
    placeholder: {
      businessName: string;
      industry: string;
      colors: string;
      slogan: string;
      iconIdea: string;
    };
    style: {
      modern: string;
      minimal: string;
      luxury: string;
      playful: string;
      tech: string;
      natural: string;
      local: string;
    };
    actions: {
      generate: string;
      regenerate: string;
      select: string;
    };
    states: {
      generating: string;
      failed: string;
      mockNotice: string;
    };
    /** 候选图给读屏念的名字 */
    candidate: string;
  };
  shell: {
    signOut: string;
    /** 侧栏的名字，也是每一页的标题 */
    platformNav: {
      create: string;
      library: string;
      products: string;
      brands: string;
      leads: string;
      guide: string;
    };
    platformShell: {
      primaryNav: string;
      accountSignOut: string;
    };
  };
  language: {
    switch: string;
  };
};

/**
 * 把嵌套字典对象的所有叶子路径展开成 dot-string 联合类型。
 * 例如 dict.shell.platformNav.create → "shell.platformNav.create".
 */
export type DotPath<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : T[K] extends Record<string, unknown>
      ? DotPath<T[K], `${Prefix}${K}.`>
      : never;
}[keyof T & string];

export type TranslationKey = DotPath<Dictionary>;
