import { env } from "cloudflare:workers";
import { sessionUser } from "@/lib/owner-auth";
import { db } from "../_shared";

async function handle(request: Request, action: "settings" | "save" | "push") {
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
    return Response.json({ error: "请通过 npm run dev 或 npm start 启动本地同步服务。" }, { status: 503 });
  }

  try {
    const body = action === "save" ? await request.text() : undefined;
    if (body && body.length > 16384) return Response.json({ error: "设置内容过长。" }, { status: 413 });
    const result = await fetch(new URL("/" + action, AMC_SYNC_BRIDGE_URL), {
      method: "POST",
      body,
      headers: { authorization: `Bearer ${AMC_SYNC_BRIDGE_TOKEN}` },
      redirect: "manual",
    });
    if (result.status >= 300 && result.status < 400) throw new Error("Unexpected sync bridge redirect");
    return Response.json(await result.json(), { status: result.status, headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("study_sync_bridge_failed", error);
    return Response.json({ error: "无法连接本机同步服务。" }, { status: 502 });
  }
}

export const GET = (request: Request) => handle(request, "settings");
export const PUT = (request: Request) => handle(request, "save");
export const POST = (request: Request) => handle(request, "push");
