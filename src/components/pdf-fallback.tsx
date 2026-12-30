"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { withRequestTimeout } from "@/lib/request-timeout";

function PageImage({ paperId }: { paperId: string }) {
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [result, setResult] = useState<{ page: number; image?: string; error?: string }>();
  const { image, error } = result?.page === page ? result : {};
  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    withRequestTimeout(controller.signal, 30_000, async signal => {
      const result = await fetch(`/api/paper/${encodeURIComponent(paperId)}/pdf?page=${page}`, { signal });
      if (!result.ok || result.headers.get("content-type") !== "image/png") throw new Error("无法生成图片");
      const blob = await result.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setResult({ page, image: url });
      setTotal(Number(result.headers.get("X-Pdf-Pages")));
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ page, error: "无法生成该页图片，请用系统阅读器打开原件。" });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [paperId, page]);
  return (
    <>
      <div className="flex items-center gap-2 text-sm">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
        第 {page} 页{total > 0 && ` / 共 ${total} 页`}
        <Button size="sm" variant="outline" disabled={page >= total} onClick={() => setPage(page + 1)}>下一页</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {image ? <img src={image} className="mx-auto w-full max-w-4xl" alt={`原文第 ${page} 页`} />
          : <p role="status" className="py-6 text-center text-sm">{error || "正在生成页面图片…"}</p>}
      </div>
    </>
  );
}

export function PdfFallback({ original, paperId, fileName, error, retry }: {
  original: string;
  paperId?: string | null;
  fileName?: string;
  error: string;
  retry: () => void;
}) {
  const [images, setImages] = useState(navigator.pdfViewerEnabled === false);
  const name = (fileName || "原文").replace(/\.pdf$/i, "") + ".pdf";
  return (
    <section className="flex h-full min-h-0 flex-col gap-2 p-3 text-sm">
      <p role="status" className="break-words">{error}。兼容预览暂不支持划词和批注。</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={retry}>重试渲染</Button>
        {paperId && <Button size="sm" variant="outline" onClick={() => setImages(!images)}>
          {images ? "浏览器预览" : "按页看图"}
        </Button>}
        <a className="underline" href={original} target="_blank" rel="noopener noreferrer">打开原件</a>
        <a className="underline" href={original} download={name}>下载 PDF</a>
      </div>
      {images && paperId ? <PageImage paperId={paperId} /> :
        <iframe className="min-h-0 w-full flex-1" title="浏览器 PDF 预览" src={original} />}
    </section>
  );
}
