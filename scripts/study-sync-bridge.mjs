import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { publicSettings, readSettings, saveSettings } from "./study-sync-settings.mjs";

export async function startStudySyncBridge(projectRoot) {
  const token = randomBytes(32).toString("hex");
  let running = false;
  const server = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    function reply(status, body) {
      response.writeHead(status);
      response.end(JSON.stringify(body));
    }

    if (request.method !== "POST" || !["/push", "/settings", "/save"].includes(request.url) ||
        request.headers.authorization !== `Bearer ${token}`) {
      reply(404, { error: "Not found" });
      return;
    }
    let settings;
    try {
      settings = readSettings(projectRoot);
      if (request.url === "/settings") {
        reply(200, publicSettings(settings));
        return;
      }
      if (request.url === "/save") {
        let body = "";
        for await (const chunk of request) {
          body += chunk.toString();
          if (body.length > 16384) throw new Error("设置内容过长。");
        }
        reply(200, saveSettings(projectRoot, JSON.parse(body)));
        return;
      }
    } catch (error) {
      reply(400, { error: error.message.startsWith("请") || error.message.startsWith("首次") ||
        error.message.startsWith("Endpoint") ? error.message : "读取或保存 S3 设置失败。" });
      return;
    }
    if (!publicSettings(settings).bucket) {
      reply(400, { error: "请先保存 S3 设置。" });
      return;
    }
    if (running) {
      reply(409, { error: "正在同步，请稍后重试。" });
      return;
    }

    running = true;
    execFile(process.execPath, ["scripts/sync-study-s3.mjs", "push"], {
      cwd: projectRoot,
      env: settings ? { ...process.env, AMC_USE_WEB_S3: "1" } : process.env,
      windowsHide: true,
      timeout: 130_000,
    }, (error, _stdout, stderr) => {
      running = false;
      if (error) {
        console.error("S3 study sync failed:", stderr.trim() || error.code);
        const code = stderr.match(/S3 error: ([A-Za-z0-9_]+)/)?.[1];
        const hints = { AccessDenied: "请检查密钥和对象写入权限。", InvalidAccessKeyId: "请检查 Access Key ID。",
          SignatureDoesNotMatch: "请检查访问密钥、区域和 Endpoint。", NoSuchBucket: "请检查桶名和区域。",
          PreconditionFailed: "远端对象已存在或已更新。请检查对象键或恢复云端记录。" };
        reply(502, { error: `S3 上传失败${code ? "（" + code + "）" : ""}。${hints[code] ?? "请检查 S3 设置和服务日志。"}` });
        return;
      }
      reply(200, { syncedAt: new Date().toISOString() });
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  server.unref();
  return { token, url: `http://127.0.0.1:${server.address().port}/push` };
}
