"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { FileText, Loader2, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { fetchFolderPdf } from "@/lib/reading-folder-client";
import { paperLink } from "@/lib/reader-links";

type FolderFile = { name: string; status: "done" | "pending" | "error" | null };
type ReadingFolder = { directory: string | null; files: FolderFile[]; error?: string };

const actionLabel = { done: "继续阅读", pending: "查看进度", error: "重试" };

export default function PaperImport({ busy, signedIn, onImport, triggerRef }: {
  triggerRef?: Ref<HTMLButtonElement>;
  busy: boolean;
  signedIn: boolean;
  onImport: (file: File) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const fileRequest = useRef<AbortController | null>(null);
  const [folder, setFolder] = useState<ReadingFolder | null>(null);
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [readingFile, setReadingFile] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!signedIn) return;

    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    const url = refresh === 0 ? "/api/reading-folder?availability=1" : "/api/reading-folder";
    fetch(url, { signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json() as ReadingFolder;
        if (!response.ok && !data.directory) throw new Error(data.error);
        if (controller.signal.aborted) return;
        setFolder(data);
        setError(data.error || "");
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("读取文件列表失败，请刷新重试");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [refresh, signedIn]);

  function refreshFiles() {
    setLoading(true);
    setError("");
    setRefresh((value) => value + 1);
  }

  function changeOpen(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      refreshFiles();
    } else {
      fileRequest.current?.abort();
      fileRequest.current = null;
      setReadingFile(null);
    }
  }

  function importFile(file: File) {
    void onImport(file).catch(() => window.alert("无法打开该 PDF，请重新选择"));
  }

  async function importFromFolder(name: string) {
    const controller = new AbortController();
    fileRequest.current = controller;
    setError("");
    setReadingFile(name);

    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
      const result = await fetchFolderPdf(name, signal);
      if (controller.signal.aborted) return;
      if ("paperId" in result) {
        window.location.assign(paperLink(result.paperId));
        return;
      }
      changeOpen(false);
      importFile(result.file);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "无法读取该 PDF");
        fileRequest.current = null;
        setReadingFile(null);
      }
    }
  }

  const directory = signedIn ? folder?.directory : null;
  const importButton = (
    <Button
      ref={triggerRef}
      onClick={directory ? undefined : () => input.current?.click()}
      size="sm"
      variant="secondary"
      className="h-8 gap-1.5"
      disabled={busy}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
      导入 PDF
    </Button>
  );

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".pdf,application/pdf"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) importFile(file);
        }}
        hidden
      />
      {directory ? (
        <Dialog open={open} onOpenChange={changeOpen}>
          <DialogTrigger asChild>{importButton}</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>待读文献</DialogTitle>
              <DialogDescription className="break-all">{directory}</DialogDescription>
            </DialogHeader>

            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            {loading ? (
              <p className="text-sm text-muted-foreground" role="status">正在读取文件列表…</p>
            ) : folder?.files.length ? (
              <ul className="max-h-[45vh] space-y-1 overflow-y-auto" aria-label="待导入 PDF">
                {folder.files.map(({ name, status }) => (
                  <li key={name}>
                    <Button
                      variant="ghost"
                      className="h-auto w-full justify-start gap-2 px-2 py-2 text-left"
                      disabled={busy || readingFile !== null}
                      onClick={() => void importFromFolder(name)}
                    >
                      {readingFile === name ? <Loader2 className="animate-spin" /> : <FileText />}
                      <span className="min-w-0 whitespace-normal break-all">{name}</span>
                      {status && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{actionLabel[status]}</span>}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : !error ? (
              <p className="text-sm text-muted-foreground">文件夹里还没有 PDF。放入文献后，点「刷新列表」。</p>
            ) : null}

            <DialogFooter>
              <Button variant="outline" disabled={loading || readingFile !== null} onClick={refreshFiles}>
                <RefreshCw /> 刷新列表
              </Button>
              <Button disabled={busy || readingFile !== null} onClick={() => {
                changeOpen(false);
                input.current?.click();
              }}>
                选择其他 PDF
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : importButton}
    </>
  );
}
