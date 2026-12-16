"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileText, FolderOpen, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import portal from "@/app/app/(hub)/portal.module.css";
import { cn } from "@/lib/utils";

type FolderFile = { name: string; version: string; status: string | null };
type Folder = { directory: string | null; files: FolderFile[]; native?: boolean; error?: string };

function fileAction(status: string | null) {
  if (status === "done") return "继续阅读";
  if (status === "pending") return "查看进度";
  if (status === "error") return "重试解析";
  return "打开并解析";
}

async function requireSuccess(response: Response) {
  if (response.ok) return response;
  const data = await response.json().catch(() => null);
  throw new Error(data?.error || "文献文件夹操作失败，请重试");
}

export function LibraryFolder() {
  const input = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState<Folder>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [trash, setTrash] = useState<FolderFile | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/reading-folder", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as Folder;
        if (!response.ok && !data.error) throw new Error("无法读取文献文件夹");
        if (!controller.signal.aborted) setFolder(data);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "无法读取文献文件夹");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setLoading(true);
    setRefresh((value) => value + 1);
  }

  async function addFiles(files: File[]) {
    if (busy || !files.length || !folder?.directory) return;
    setBusy(true);
    setError("");
    setMessage("");
    const failures: string[] = [];
    let saved = 0;
    try {
      for (const file of files) {
        try {
          const body = new FormData();
          body.append("file", file);
          await requireSuccess(await fetch("/api/reading-folder", { method: "POST", body }));
          saved++;
        } catch (failure) {
          failures.push(`${file.name} · ${failure instanceof Error ? failure.message : "添加失败"}`);
        }
      }
      if (saved) setMessage(`已添加 ${saved} 份 PDF`);
      if (failures.length) setError(failures.join("\n"));
    } finally {
      reload();
      setBusy(false);
    }
  }

  async function chooseFolder() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await requireSuccess(await fetch("/api/reading-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "choose" }),
      }));
      const data = await response.json();
      if (data.directory) reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法选择文献文件夹");
    } finally {
      setBusy(false);
    }
  }

  async function confirmTrash() {
    if (!trash || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await requireSuccess(await fetch(`/api/reading-folder?${new URLSearchParams({ file: trash.name, version: trash.version })}`, { method: "DELETE" }));
      setMessage("已移到废纸篓");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法移到废纸篓");
    } finally {
      setTrash(null);
      reload();
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4" aria-label="文献文件夹">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto flex min-w-0 items-center gap-2 text-sm text-muted-foreground"><FolderOpen className="size-4 shrink-0" /><span className="break-all">{folder?.directory || "本机文献文件夹"}</span></span>
        {folder?.native && <Button variant="outline" size="sm" onClick={() => void chooseFolder()} disabled={busy}><FolderOpen />选择文件夹</Button>}
        <Button variant="outline" size="sm" onClick={() => { setError(""); reload(); }} disabled={loading || busy}><RefreshCw />刷新</Button>
      </div>
      {folder?.error && <p role="alert" className="text-sm text-destructive">{folder.error}</p>}
      {error && <p role="alert" className="whitespace-pre-line rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm break-words text-destructive">{error}</p>}
      {message && <p role="status" className="text-sm text-primary">{message}</p>}
      {folder?.directory && (
        <div className={cn("flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-[var(--hub-accent)]/40 bg-linear-to-r from-[var(--hub-highlight)] to-[var(--hub-surface)] p-5 sm:px-6", dragging && "border-primary ring-2 ring-primary/30")}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(event) => { event.preventDefault(); setDragging(false); void addFiles(Array.from(event.dataTransfer.files)); }}>
          <div className="flex items-center gap-3"><Upload className="size-11 rounded-xl border bg-card p-2.5 text-[var(--hub-accent)]" /><div><p className="text-sm font-medium">拖拽 PDF 到这里</p><p className="mt-0.5 text-xs text-muted-foreground">单份文件最多 50 MB</p></div></div>
          <Button className="rounded-full has-[>svg]:px-5" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}添加 PDF</Button>
          <input ref={input} hidden type="file" accept=".pdf,application/pdf" multiple onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void addFiles(files);
          }} />
        </div>
      )}
      {loading && <p role="status" className="text-sm text-muted-foreground">正在读取文件列表…</p>}
      {folder && !folder.error && !loading && folder.files.length === 0 && <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">{folder.directory ? "文件夹里还没有 PDF。" : "从本机桌面快捷方式打开 MedReader，即可使用文献文件夹。"}</p>}
      {Boolean(folder?.files.length) && (
        <ul className={cn(portal.panel, portal.list, "divide-y overflow-hidden")}>
          {folder?.files.map((file) => (
            <li key={file.name} className="flex items-center gap-2 px-3 py-2 sm:px-4">
              <Link href={`/app?${new URLSearchParams({ source: file.name })}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 hover:bg-muted">
                <FileText className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 break-words text-sm font-medium">{file.name}</span>
                <span className="shrink-0 rounded-full bg-[var(--hub-highlight)] px-2.5 py-1 text-xs text-[var(--hub-accent)]">{fileAction(file.status)}</span>
              </Link>
              {folder.native && <Button variant="ghost" size="icon" disabled={busy || loading} aria-label={`将 ${file.name} 移到废纸篓`} onClick={() => setTrash(file)}><Trash2 /></Button>}
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={Boolean(trash)} onOpenChange={(open) => { if (!open && !busy) setTrash(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>将 PDF 移到废纸篓？</AlertDialogTitle>
            <AlertDialogDescription className="break-words">{trash?.name} 将从文献文件夹移走。已导入的阅读记录和批注仍可打开。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void confirmTrash()}>移到废纸篓</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
