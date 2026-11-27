import { env } from "cloudflare:workers";
import { sessionUser } from "@/lib/owner-auth";
import { db } from "../_shared";

export async function POST(request: Request) {
  if (request.headers.get("x-amc-study-sync") !== "1") {
    return Response.json({ error: "无效的同步请求。" }, { status: 403 });
  }
  if (!await sessionUser(db(), request)) {
    return Response.json({ error: "请先登录。" }, { status: 401 });
  }

  const { AMC_SYNC_BRIDGE_URL, AMC_SYNC_BRIDGE_TOKEN } = env as {
    AMC_SYNC_BRIDGE_URL?: string;
    AMC_SYNC_BRIDGE_TOKEN?: string;
  };
  if (!AMC_SYNC_BRIDGE_URL || !AMC_SYNC_BRIDGE_TOKEN) {
    return Response.json({ error: "S3 尚未配置。请在启动服务前设置 AMC_S3_BUCKET 和 AMC_S3_KEY。" }, { status: 503 });
  }

  try {
    const result = await fetch(AMC_SYNC_BRIDGE_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${AMC_SYNC_BRIDGE_TOKEN}` },
      redirect: "manual",
    });
    if (result.status >= 300 && result.status < 400) throw new Error("Unexpected sync bridge redirect");
    return Response.json(await result.json(), { status: result.status });
  } catch (error) {
    console.error("study_sync_bridge_failed", error);
    return Response.json({ error: "无法连接本机同步服务。" }, { status: 502 });
  }
}
