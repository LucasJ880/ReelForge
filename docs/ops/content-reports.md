# 有人举报了一支视频

客户在成片详情页最下面点「举报内容」，记录存进表 `ContentReport`。每分钟的巡检（`ops-monitor-service.ts`）看到没处理的就告警：
来了新的马上报一次，一直没处理每天提醒一次（告警类型 `content_report`；没配群机器人就发邮件，邮件也没配只进日志）。

没有专门的页面，用内部账号（OPERATOR 或 SUPER_ADMIN）登录网站，再打开浏览器的开发者工具处理。

1. 看明细：登录后直接打开 `/api/internal/reports`（最近 100 条，含原因、说明、举报人的邮箱、`targetBriefId`）。
2. 处理一条：在网站任意一页的控制台里运行，把编号和说明换掉。

   ```js
   await fetch("/api/internal/reports/<举报编号>", {
     method: "PATCH",
     headers: { "content-type": "application/json" },
     body: JSON.stringify({ action: "takedown", resolutionNote: "写清楚为什么这样处理" }),
   }).then((r) => r.json());
   ```

   | `action` | 结果 |
   |---|---|
   | `review` | 记成「处理中」，不再告警 |
   | `takedown` | 下架：成品库里不再显示这支视频，文件和记录都留着 |
   | `dismiss` | 不成立，记成「已驳回」 |

涉及隐私、肖像、侵权的，先下架再核实。下架只是不再显示，不删除文件；客户要求彻底删除时走 [privacy-requests.md](privacy-requests.md)。
