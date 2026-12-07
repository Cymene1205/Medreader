"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { KNOWLEDGE_CONTENT_LIMIT, KNOWLEDGE_FILE_LIMIT, KNOWLEDGE_PATH, type NewKnowledgeDocument } from "@/lib/knowledge/shared";

const labelStyle = "grid gap-2 text-sm font-medium";
const hintStyle = "text-xs leading-relaxed text-[var(--hub-secondary)]";

export function KnowledgeForm() {
  const router = useRouter();
  const [kind, setKind] = useState<NewKnowledgeDocument["kind"]>("reference");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [importedFile, setImportedFile] = useState("");
  const [status, setStatus] = useState<"reading" | "saving" | "idle">("idle");
  const [error, setError] = useState("");
  const waiting = status !== "idle";

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    if (!/\.(md|markdown|txt)$/i.test(file.name)) {
      setError("请选择 Markdown 或 TXT 文件。");
      return;
    }
    if (file.size > KNOWLEDGE_FILE_LIMIT) {
      setError("文件过大。请拆分后导入，每份资料最多 120,000 个字符。");
      return;
    }

    setStatus("reading");
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (text.length > KNOWLEDGE_CONTENT_LIMIT || !text.trim()) {
        setError(text.trim() ? "资料正文最多 120,000 个字符。" : "文件里没有可导入的正文。");
        return;
      }
      setContent(text);
      setTitle((current) => current || file.name.replace(/\.(md|markdown|txt)$/i, "").slice(0, 180));
      setImportedFile(file.name);
    } catch {
      setError("无法读取文件，请确认文件使用 UTF-8 编码。");
    } finally {
      setStatus("idle");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waiting) return;
    setStatus("saving");
    setError("");
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    const body: NewKnowledgeDocument = kind === "dictionary" ? {
      kind,
      term: field("term"),
      translation: field("translation"),
      aliases: field("aliases").split(/[,，;；\n]+/).map((alias) => alias.trim()).filter(Boolean),
      definition: field("definition"),
    } : { kind, title, content, sourceUrl: field("sourceUrl") };

    try {
      const response = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "保存失败，请重试。");
        setStatus("idle");
        return;
      }
      router.push(result.href);
      router.refresh();
    } catch {
      setError("保存失败，请检查连接后重试。");
      setStatus("idle");
    }
  }

  return (
    <form onSubmit={save} className="space-y-5 rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)] p-4 sm:p-6">
      <Tabs value={kind} onValueChange={(value) => {
        setKind(value === "dictionary" ? "dictionary" : "reference");
        setError("");
      }}>
        <TabsList aria-label="资料类型">
          <TabsTrigger value="reference" disabled={waiting}>参考资料</TabsTrigger>
          <TabsTrigger value="dictionary" disabled={waiting}>词典词条</TabsTrigger>
        </TabsList>
        <TabsContent forceMount value="reference" className="data-[state=inactive]:hidden">
          <fieldset disabled={waiting || kind !== "reference"} className="grid gap-4 pt-3">
            <label className={labelStyle}>
              导入 Markdown 或文本文件（选填）
              <Input type="file" accept=".md,.markdown,.txt" onChange={loadFile} aria-describedby="source-file-note" />
              <span id="source-file-note" className={hintStyle}>
                {importedFile ? `已读取 ${importedFile}` : "也可以直接填写或粘贴正文。PDF 请从文献页导入。"}
              </span>
            </label>
            <label className={labelStyle}>
              资料标题
              <Input name="title" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={180} />
            </label>
            <label className={labelStyle}>
              正文
              <Textarea name="content" value={content} onChange={(event) => setContent(event.target.value)}
                required maxLength={KNOWLEDGE_CONTENT_LIMIT} rows={10} className="min-h-52" />
            </label>
            <label className={labelStyle}>
              来源网址（选填）
              <Input name="sourceUrl" type="url" maxLength={2048} placeholder="https://" />
            </label>
          </fieldset>
        </TabsContent>
        <TabsContent forceMount value="dictionary" className="data-[state=inactive]:hidden">
          <fieldset disabled={waiting || kind !== "dictionary"} className="grid gap-4 pt-3">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelStyle}>
                英文术语
                <Input name="term" required maxLength={160} />
              </label>
              <label className={labelStyle}>
                中文释义
                <Input name="translation" required maxLength={160} />
              </label>
            </div>
            <label className={labelStyle}>
              缩写或别名（选填）
              <Input name="aliases" maxLength={1640} placeholder="用逗号分隔" />
            </label>
            <label className={labelStyle}>
              用法说明（选填）
              <Textarea name="definition" rows={4} maxLength={1200} />
            </label>
          </fieldset>
        </TabsContent>
      </Tabs>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={waiting}>
          {waiting && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {status === "saving" ? "保存并建立索引…" : status === "reading" ? "读取文件…" : "保存到知识库"}
        </Button>
        <Button asChild variant="outline"><Link href={KNOWLEDGE_PATH}>返回列表</Link></Button>
      </div>
    </form>
  );
}
