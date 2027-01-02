import { redirect } from "next/navigation";

/** 上手页撤掉了：注册完直接进新建视频页。旧邮件、旧书签里的这个地址照样能用。 */
export default function WelcomePage() {
  redirect("/app/create");
}
