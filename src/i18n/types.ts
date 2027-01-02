/** 字典的形状：三种语言各一份，少一个键就编译不过。 */
export type Dictionary = {
  common: {
    close: string;
    showPassword: string;
    hidePassword: string;
    /** 读屏的地标清单里，提示那一块的名字 */
    notifications: string;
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
