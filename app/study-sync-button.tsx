"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const initial = { bucket: "", key: "amc/owner-study.json", region: "us-east-1", endpoint: "",
  accessKeyId: "", secretAccessKey: "" };

async function request(method: string, settings?: typeof initial) {
  const response = await fetch("/api/study-sync", { method, cache: "no-store",
    headers: { "x-amc-study-sync": "1", "content-type": "application/json" },
    body: settings ? JSON.stringify(settings) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "同步请求失败。");
  return data;
}

export function StudySyncButton() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [savedKeys, setSavedKeys] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);

  async function toggle(next: boolean) {
    if (busy) return;
    setOpen(next);
    setForm(initial);
    setReady(false);
    setDirty(false);
    setMessage("");
    if (!next) return;
    setBusy(true);
    try {
      const data = await request("GET");
      setForm({ ...initial, bucket: data.bucket, key: data.key, region: data.region, endpoint: data.endpoint });
      setSavedKeys(data.hasCredentials);
      setReady(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "读取设置失败。");
    } finally { setBusy(false); }
  }

  async function submit(upload: boolean) {
    setBusy(true);
    setMessage("");
    let saved = false;
    try {
      if (dirty || !upload) {
        await request("PUT", form);
        saved = true;
        setSavedKeys(true);
        setDirty(false);
        setForm(f => ({ ...f, accessKeyId: "", secretAccessKey: "" }));
      }
      if (upload) {
        const result = await request("POST");
        setMessage("同步成功 · " + new Date(result.syncedAt).toLocaleString());
      } else setMessage("S3 设置已保存。");
    } catch (error) {
      setMessage((saved ? "设置已保存。" : "") + (error instanceof Error ? error.message : "请求失败。"));
    } finally { setBusy(false); }
  }

  function field(name: keyof typeof initial, label: string, placeholder = "") {
    const credential = name === "accessKeyId" || name === "secretAccessKey";
    return <label className="grid gap-1 text-sm">
      {label}
      <input className="rounded-md border px-3 py-2" type={credential ? "password" : "text"}
        autoComplete={credential ? "new-password" : "off"} spellCheck={false}
        value={form[name]} placeholder={credential && savedKeys ? "已保存，留空沿用" : placeholder}
        onChange={e => { setDirty(true); setForm({ ...form, [name]: e.target.value }); }} />
    </label>;
  }

  return <Dialog open={open} onOpenChange={toggle}>
    <DialogTrigger asChild><Button size="sm" variant="outline">同步到 S3</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>S3 同步设置</DialogTitle>
        <DialogDescription>将答题记录、笔记和复习进度备份到你的存储桶。</DialogDescription>
      </DialogHeader>
      <fieldset disabled={busy || !ready} className="grid gap-3">
        {field("bucket", "存储桶名称", "my-study-backups")}
        {field("key", "备份对象键")}
        {field("region", "区域", "us-east-1")}
        {field("endpoint", "Endpoint（AWS S3 可留空）", "https://…")}
        {field("accessKeyId", "Access Key ID")}
        {field("secretAccessKey", "Secret Access Key")}
      </fieldset>
      <p role="status" hidden={!message} className="text-sm">{message}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={busy || !ready} onClick={() => void submit(false)}>保存设置</Button>
        <Button disabled={busy || !ready} onClick={() => void submit(true)}>{busy ? "处理中…" : dirty ? "保存并同步" : "立即同步"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
