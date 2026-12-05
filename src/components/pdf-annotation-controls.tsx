"use client";

import { useState } from "react";
import { Highlighter, Languages, MessageSquare, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_ANNOTATION_NOTE, type AnnotationInput, type PdfAnnotation } from "@/lib/pdf-annotations";
import { cn } from "@/lib/utils";

type Mark = Omit<AnnotationInput, "note">;

export function PdfAnnotationControls({ mark, existing, allowSave, anchor, save, remove, translate, close }: {
  mark: Mark;
  existing?: PdfAnnotation;
  allowSave: boolean;
  anchor: { left: number; top: number; bottom: number; viewerWidth: number; viewerHeight: number };
  save: (input: AnnotationInput, id?: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  translate: () => void;
  close: () => void;
}) {
  const [editing, setEditing] = useState(Boolean(existing?.note));
  const [note, setNote] = useState(existing?.note || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const width = Math.min(editing ? 288 : 258, anchor.viewerWidth - 16);
  const height = editing ? 245 : 48;
  const left = Math.max(8, Math.min(anchor.left, anchor.viewerWidth - width - 8));
  const top = Math.max(8, Math.min(
    anchor.top > height + 8 ? anchor.top - height : anchor.bottom + 8,
    anchor.viewerHeight - height - 8,
  ));

  async function commit(operation: () => Promise<void>) {
    setSaving(true);
    setError("");
    try {
      await operation();
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "标注操作失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{ left, top, ...(editing ? { width } : {}), maxHeight: anchor.viewerHeight - top - 8 }}
      aria-label={editing ? "编辑批注" : "文字标注"}
      role="group"
      className={cn("absolute z-20 overflow-auto rounded-lg border bg-popover text-popover-foreground shadow-lg", editing ? "p-3" : "p-1")}
      onKeyDown={(event) => { if (event.key === "Escape" && !saving) close(); }}
    >
      {editing ? (
        <form onSubmit={(event) => {
          event.preventDefault();
          void commit(() => save({ ...mark, note: note.trim() || null }, existing?.id));
        }}>
          <p className="text-xs text-muted-foreground">第 {mark.rectangles[0].page} 页</p>
          <blockquote className="my-2 line-clamp-3 border-l-2 border-amber-400 pl-2 text-xs leading-relaxed">{mark.quote}</blockquote>
          <Textarea autoFocus className="min-h-20 text-sm" aria-label="批注内容" placeholder="写下你的批注…" value={note} maxLength={MAX_ANNOTATION_NOTE} onChange={(event) => setNote(event.target.value)} />
          <div className="mt-2 flex items-center justify-end gap-1">
            {existing && <Button type="button" size="sm" variant="ghost" className="mr-auto" aria-label="删除标注" disabled={saving} onClick={() => void commit(() => remove(existing.id))}><Trash2 /></Button>}
            <Button type="button" size="sm" variant="ghost" onClick={close} disabled={saving}>取消</Button>
            <Button type="submit" size="sm" disabled={saving || (!existing && !note.trim())}>保存</Button>
          </div>
        </form>
      ) : (
        <div className="flex items-center whitespace-nowrap">
          {!existing && allowSave && <Button size="sm" variant="ghost" disabled={saving} onClick={() => void commit(() => save({ ...mark, note: null }))}><Highlighter />高亮</Button>}
          {allowSave && <Button size="sm" variant="ghost" disabled={saving} onClick={() => setEditing(true)}><MessageSquare />批注</Button>}
          {existing ? (
            <Button size="sm" variant="ghost" aria-label="删除标注" disabled={saving} onClick={() => void commit(() => remove(existing.id))}><Trash2 /></Button>
          ) : (
            <Button size="sm" variant="ghost" disabled={saving} onClick={translate}><Languages />翻译</Button>
          )}
          <Button size="icon" variant="ghost" className="size-7" aria-label="关闭标注工具" disabled={saving} onClick={close}><X /></Button>
        </div>
      )}
      {error && <p role="alert" className="px-2 py-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function PdfAnnotationsPanel({ items, loading, error, retry, onJump, activeId }: {
  items: PdfAnnotation[];
  loading: boolean;
  error?: string;
  retry: () => void;
  onJump: (annotation: PdfAnnotation) => void;
  activeId?: string;
}) {
  const ordered = [...items].sort((a, b) => {
    const [first] = a.rectangles;
    const [second] = b.rectangles;
    return first.page - second.page || first.y - second.y || first.x - second.x;
  });

  return (
    <div className="h-full overflow-y-auto p-3">
      {loading && <p role="status" className="text-xs text-muted-foreground">正在加载标注…</p>}
      {error && <div role="alert" className="flex items-center gap-2 text-xs text-destructive">{error}<Button size="sm" variant="outline" onClick={retry}>重试</Button></div>}
      {!loading && !error && ordered.length === 0 && <p className="text-xs text-muted-foreground">在「原文 PDF」选中文字，就可以高亮或写批注。</p>}
      <ul className="space-y-2">
        {ordered.map((annotation) => (
          <li key={annotation.id}>
            <button type="button" className={cn("w-full rounded-md border p-2.5 text-left hover:bg-accent", activeId === annotation.id && "border-amber-500")} onClick={() => onJump(annotation)}>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {annotation.note ? <MessageSquare className="size-3.5" /> : <Highlighter className="size-3.5" />}
                第 {annotation.rectangles[0].page} 页
              </span>
              <span className="mt-1 line-clamp-2 break-words text-xs leading-relaxed">{annotation.quote}</span>
              {annotation.note && <span className="mt-1 block whitespace-pre-wrap break-words text-sm">{annotation.note}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
