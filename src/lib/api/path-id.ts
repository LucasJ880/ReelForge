/**
 * 路径里的 id 长得像不像库里的 id（cuid / uuid / 短码）。不像的直接按「没有这条」答：
 * 零字节、乱码一路传进查询，数据库报 22021，接口回 500，日志里留一条数据库错误。
 */
export const isPathId = (value: string): boolean => /^[A-Za-z0-9_-]{1,64}$/u.test(value);
