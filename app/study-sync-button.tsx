"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function StudySyncButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function sync() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/study-sync", {
        method: "POST",
        headers: { "x-amc-study-sync": "1" },
      });
      const result = await response.json();
      setMessage(response.ok
        ? `S3 同步成功 · ${new Date(result.syncedAt).toLocaleString()}`
        : result.error);
    } catch {
      setMessage("同步请求失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void sync()}>
      {busy ? "同步中…" : "同步到 S3"}
    </Button>
    <span role="status" hidden={!message}>{message}</span>
  </>;
}
