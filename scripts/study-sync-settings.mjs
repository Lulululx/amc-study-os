import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

function settingsPath(root) {
  return join(root, ".sites-runtime", "study-sync.json");
}

export function readSettings(root) {
  try {
    return JSON.parse(readFileSync(settingsPath(root), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

export function publicSettings(settings) {
  return {
    bucket: settings?.bucket ?? process.env.AMC_S3_BUCKET ?? "",
    key: settings?.key ?? process.env.AMC_S3_KEY ?? "amc/owner-study.json",
    region: settings?.region ?? process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1",
    endpoint: settings?.endpoint ?? process.env.AMC_S3_ENDPOINT ?? "",
    hasCredentials: Boolean(settings?.secretAccessKey),
  };
}

export function saveSettings(root, input) {
  const saved = readSettings(root);
  const { bucket, key, region, endpoint, accessKeyId, secretAccessKey } = input;
  if (![bucket, key, region, endpoint, accessKeyId, secretAccessKey].every(v => typeof v === "string") ||
      !bucket.trim() || !key.trim() || !region.trim()) throw new Error("请填写桶名、对象键和区域。");
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket.trim()) || !/^[a-z0-9-]+$/.test(region.trim())) {
    throw new Error("请检查桶名和区域格式。");
  }
  const address = endpoint.trim();
  if (address) {
    let url;
    try { url = new URL(address); } catch {}
    if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      throw new Error("Endpoint 应为 HTTPS 服务地址。");
    }
  }
  const reuse = !accessKeyId && !secretAccessKey && saved?.endpoint === address && saved?.secretAccessKey;
  if (!reuse && (!accessKeyId.trim() || !secretAccessKey.trim())) {
    throw new Error("首次设置或更换 Endpoint 时，请同时填写两项访问密钥。");
  }
  const settings = { bucket: bucket.trim(), key: key.trim(), region: region.trim(), endpoint: address,
    accessKeyId: reuse ? saved.accessKeyId : accessKeyId.trim(),
    secretAccessKey: reuse ? saved.secretAccessKey : secretAccessKey.trim() };
  mkdirSync(join(root, ".sites-runtime"), { recursive: true, mode: 0o700 });
  const path = settingsPath(root);
  const temp = path + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(settings), { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
  return publicSettings(settings);
}
