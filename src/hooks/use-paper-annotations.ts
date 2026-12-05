"use client";

import { useCallback, useEffect, useState } from "react";
import type { AnnotationInput, PdfAnnotation } from "@/lib/pdf-annotations";

type Snapshot = { key: string; items: PdfAnnotation[]; error?: string };
const empty: PdfAnnotation[] = [];

async function requireSuccess(response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "标注操作失败，请重试");
  }
  return response;
}

export function usePaperAnnotations(paperId: string | null, userId?: string) {
  const key = userId && paperId ? `${userId}/${paperId}` : "";
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key || !paperId) return;
    const controller = new AbortController();
    fetch(`/api/annotations?${new URLSearchParams({ paperId })}`, { signal: controller.signal, cache: "no-store" })
      .then(requireSuccess)
      .then((response) => response.json())
      .then((items: PdfAnnotation[]) => {
        if (!controller.signal.aborted) setSnapshot({ key, items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshot({ key, items: [], error: "无法加载标注" });
      });
    return () => controller.abort();
  }, [key, paperId, attempt]);

  const save = useCallback(async (input: AnnotationInput, id?: string) => {
    if (!key) throw new Error("请先登录并打开论文");
    const response = await requireSuccess(await fetch("/api/annotations", {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(id ? { id, note: input.note } : { paperId, ...input }),
    }));
    const saved: PdfAnnotation = await response.json();
    setSnapshot((previous) => {
      if (previous?.key !== key) return previous;
      const items = id ? previous.items.map((item) => item.id === id ? saved : item) : [...previous.items, saved];
      return { key, items };
    });
  }, [key, paperId]);

  const remove = useCallback(async (id: string) => {
    if (!key) throw new Error("请先登录并打开论文");
    await requireSuccess(await fetch(`/api/annotations?${new URLSearchParams({ id })}`, { method: "DELETE" }));
    setSnapshot((previous) => previous?.key === key
      ? { key, items: previous.items.filter((item) => item.id !== id) }
      : previous);
  }, [key]);

  const current = snapshot?.key === key ? snapshot : undefined;
  return {
    items: current?.items ?? empty,
    loading: Boolean(key && !current),
    error: current?.error,
    ready: Boolean(key && current && !current.error),
    save,
    remove,
    retry: () => { setSnapshot(undefined); setAttempt((value) => value + 1); },
  };
}
