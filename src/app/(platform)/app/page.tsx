import { redirect } from "next/navigation";

/** /app 没有自己的页面：进来就是创作页（登录由上一层的 layout 管）。 */
export default function PlatformHomePage() {
  redirect("/app/create");
}
