"use client";

import { useEffect, useState } from "react";

function openImages(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("amc-question-images", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function localImage(id: string, file?: Blob): Promise<Blob | undefined> {
  const db = await openImages();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("images", file ? "readwrite" : "readonly");
      const store = tx.objectStore("images");
      const request = file ? store.put(file, id) : store.get(id);
      tx.oncomplete = () => resolve(file ?? request.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

function driveLink(url: string) {
  try {
    const source = new URL(url);
    const id = source.searchParams.get("id");
    if (source.hostname === "drive.google.com" && id && /^[\w-]+$/.test(id)) {
      return "https://drive.google.com/file/d/" + id + "/view";
    }
  } catch { /* Bundled images have relative URLs. */ }
  return null;
}

export function QuestionImage({ url, questionId }: { url: string; questionId: string }) {
  const [file, setFile] = useState<Blob>();
  const [preview, setPreview] = useState("");
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const source = driveLink(url);
  useEffect(() => {
    let active = true;
    localImage(questionId).then(image => { if (active && image) setFile(image); }).catch(() => {});
    return () => { active = false; };
  }, [questionId]);
  useEffect(() => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    setFailed(false);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  async function importImage(image: File) {
    setPending(true);
    setError("");
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(image.type)) throw new Error("请选择 JPG、PNG 或 WebP 图片。");
      const bitmap = await createImageBitmap(image);
      bitmap.close();
      await localImage(questionId, image);
      setFile(image);
    } catch { setError("保存失败，请检查图片格式和浏览器存储空间。"); }
    finally { setPending(false); }
  }

  return <>
    {!failed && <img src={preview || url} alt={`题目 ${questionId} 的原图`} onError={() => setFailed(true)} />}
    {(failed || preview) && <div className={failed ? "visual-fallback" : ""}>
      {failed && <><b>图片预览不可用</b><span>{source ? "请在 Google Drive 查看原图，或从题目原始资料补图。" : "可从题目原始资料补图。"}</span></>}
      {source && <a href={source} target="_blank" rel="noopener noreferrer">在 Google Drive 打开原图</a>}
      <label>{preview ? "更换本题原图" : "补入本题原图"}（保存在此浏览器）
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={pending}
          onChange={event => { const image = event.target.files?.[0]; event.target.value = ""; if (image) void importImage(image); }} />
      </label>
      {error && <span role="alert">{error}</span>}
    </div>}
  </>;
}
