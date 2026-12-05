"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { updateReadingProgress } from "@/hooks/use-reading-progress";
import { Button } from "@/components/ui/button";

export function SavedReadingAction({ paperId, read }: { paperId: string; read: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    setSaving(true);
    setError("");
    try {
      await updateReadingProgress(paperId, !read);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法保存阅读状态");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      <Button size="sm" variant="outline" disabled={saving} onClick={() => void toggle()}>{read ? "改为在读" : "标为已读"}</Button>
    </div>
  );
}
