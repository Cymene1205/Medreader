"use client";

import { useEffect, useRef, useState } from "react";

export async function updateReadingProgress(paperId: string, read?: boolean, signal?: AbortSignal) {
  const response = await fetch("/api/reading-progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paperId, read }),
    signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "无法保存阅读状态");
  }
  const data: { readAt: string | null } = await response.json();
  return Boolean(data.readAt);
}

export function useReadingProgress(paperId: string | null, userId?: string) {
  const [state, setState] = useState<{ paperId: string; read: boolean }>();
  const [saving, setSaving] = useState(false);
  const revision = useRef(0);
  const read = state?.paperId === paperId && state.read;

  useEffect(() => {
    if (!paperId || !userId) return;
    const controller = new AbortController();
    const opened = ++revision.current;
    updateReadingProgress(paperId, undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted && opened === revision.current) setState({ paperId, read: value });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [paperId, userId]);

  async function toggle() {
    if (!paperId || !userId) return;
    ++revision.current;
    setSaving(true);
    try {
      const value = await updateReadingProgress(paperId, !read);
      setState({ paperId, read: value });
    } finally {
      setSaving(false);
    }
  }
  return { read, saving, toggle };
}
