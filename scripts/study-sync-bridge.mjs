import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";

export async function startStudySyncBridge(projectRoot) {
  if (!process.env.AMC_S3_BUCKET || !process.env.AMC_S3_KEY) return null;
  const token = randomBytes(32).toString("hex");
  let running = false;
  const server = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    function reply(status, body) {
      response.writeHead(status);
      response.end(JSON.stringify(body));
    }

    if (request.method !== "POST" || request.url !== "/push" ||
        request.headers.authorization !== `Bearer ${token}`) {
      reply(404, { error: "Not found" });
      return;
    }
    if (running) {
      reply(409, { error: "正在同步，请稍后重试。" });
      return;
    }

    running = true;
    execFile(process.execPath, ["scripts/sync-study-s3.mjs", "push"], {
      cwd: projectRoot,
      windowsHide: true,
      timeout: 130_000,
    }, (error, _stdout, stderr) => {
      running = false;
      if (error) {
        console.error("S3 study sync failed:", stderr.trim() || error.code);
        reply(502, { error: "S3 上传失败，请查看服务器日志。" });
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
