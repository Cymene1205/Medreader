import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, BookOpenText, Download, FileText, LibraryBig, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { ensureKnowledge } from "@/lib/knowledge/indexing";
import { knowledgeVisibility, resultLink, searchKnowledge } from "@/lib/knowledge/search";
import { KNOWLEDGE_PATH, knowledgeKinds, knowledgeLink, type KnowledgeKind } from "@/lib/knowledge/shared";
import { paperLink, paperPageLink } from "@/lib/reader-links";

const kinds: KnowledgeKind[] = ["dictionary", "reference", "paper"];
const icons = { dictionary: BookOpenText, reference: LibraryBig, paper: FileText };
const panel = "overflow-hidden rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)]";

export default async function KnowledgePage({ searchParams }: {
  searchParams: Promise<{ q?: string; kind?: string; doc?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login?callbackUrl=/app/knowledge");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 200) : "";
  const kind = kinds.find((value) => value === params.kind);
  const personalOnly = params.kind === "mine";
  const filter = personalOnly ? "mine" : kind;
  const doc = typeof params.doc === "string" ? params.doc : null;
  const scope = { userId: user.id };
  const categories = kind ? [kind] : personalOnly ? kinds.filter((value) => value !== "paper") : kinds;

  if (!q && !personalOnly) await ensureKnowledge(scope);
  const [results, documents, selected] = await Promise.all([
    q ? searchKnowledge(q, { ...scope, kind, personalOnly, limit: 30 }) : [],
    !q && !doc ? db.knowledgeDocument.findMany({
      where: knowledgeVisibility(user.id, kind, personalOnly),
      select: { id: true, kind: true, title: true, paperId: true, ownerId: true, _count: { select: { chunks: true } } },
      orderBy: [{ updatedAt: "desc" }, { title: "asc" }],
    }) : [],
    doc ? db.knowledgeDocument.findFirst({
      where: { id: doc, ...knowledgeVisibility(user.id) },
      include: { chunks: { select: { position: true, heading: true, page: true, text: true }, orderBy: { position: "asc" } } },
    }) : null,
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-cn text-3xl font-semibold sm:text-4xl">知识库</h1>
          <p className="mt-2 text-sm text-[var(--hub-secondary)]">搜索词条、参考资料和已解析论文。工作台问答与翻译可直接引用这里的内容。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href="/app">去工作台提问 <ArrowUpRight className="size-4" /></Link></Button>
          <Button asChild><Link href={`${KNOWLEDGE_PATH}/add`}><Plus className="size-4" /> 添加资料</Link></Button>
        </div>
      </div>

      <form action={KNOWLEDGE_PATH} className="flex items-center gap-2">
        {filter && <input type="hidden" name="kind" value={filter} />}
        <Input type="search" name="q" defaultValue={q} maxLength={200} aria-label="搜索知识库" placeholder="例如 CI、主要结局或论文标题" className="max-w-lg bg-[var(--hub-surface)]" />
        <Button type="submit" aria-label="搜索知识库"><Search className="size-4" /> 搜索</Button>
      </form>
      <nav aria-label="资料类型" className="flex flex-wrap gap-2">
        {([undefined, ...kinds, "mine"] as const).map((type) => {
          const query = new URLSearchParams();
          if (type) query.set("kind", type);
          if (q) query.set("q", q);
          return (
            <Button key={type ?? "all"} asChild size="sm" variant={filter === type && !doc ? "default" : "outline"}>
              <Link href={query.size ? `${KNOWLEDGE_PATH}?${query}` : KNOWLEDGE_PATH}
                aria-current={filter === type && !doc ? "page" : undefined}>{type === "mine" ? "我添加的" : type ? knowledgeKinds[type] : "全部"}</Link>
            </Button>
          );
        })}
      </nav>

      {doc ? (
        selected ? (
          <article className={panel}>
            <div className="space-y-3 border-b border-[var(--hub-border)] p-5">
              <Link href={KNOWLEDGE_PATH} className="inline-flex items-center gap-1.5 text-xs text-[var(--hub-secondary)] hover:underline">
                <ArrowLeft className="size-3.5" /> 返回资料列表
              </Link>
              <h2 className="break-words font-serif-cn text-2xl font-semibold">{selected.title}</h2>
              <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--hub-accent)]">
                {selected.ownerId === user.id && <span className="text-[var(--hub-secondary)]">我添加的</span>}
                {selected.sourceUrl && <a href={selected.sourceUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 hover:underline">查看参考来源 <ArrowUpRight className="size-4" /></a>}
                {selected.paperId && (
                  <>
                    <Link href={paperLink(selected.paperId)} className="hover:underline">打开原文</Link>
                    {selected.chunks.length > 0 && <a href={`/api/knowledge/markdown/${encodeURIComponent(selected.paperId)}`} className="inline-flex items-center gap-1 hover:underline"><Download className="size-4" /> 下载 Markdown</a>}
                  </>
                )}
                {selected.originalText && <a href={`/api/knowledge/markdown/${encodeURIComponent(selected.id)}`} className="inline-flex items-center gap-1 hover:underline"><Download className="size-4" /> 下载 Markdown</a>}
              </div>
            </div>
            {selected.chunks.length === 0 && <p className="p-5 text-sm text-[var(--hub-secondary)]">这篇论文暂无可检索的文字。</p>}
            <div className="divide-y divide-[var(--hub-border)]">
              {selected.chunks.map(({ position, heading, page, text }) => (
                <section key={position} id={`part-${position}`} className="scroll-mt-20 space-y-2 p-5 target:bg-[var(--hub-highlight)]">
                  {(heading || page) && (
                    <h3 className="flex flex-wrap items-baseline gap-3 text-sm font-semibold">
                      {heading}
                      {page && selected.paperId && <Link href={paperPageLink(selected.paperId, page)} className="font-normal text-[var(--hub-accent)] hover:underline">PDF 第 {page} 页</Link>}
                    </h3>
                  )}
                  <p className="whitespace-pre-wrap break-words text-sm leading-7">{text}</p>
                </section>
              ))}
            </div>
          </article>
        ) : <p className={`${panel} p-5 text-sm`}>找不到这份资料。</p>
      ) : q ? (
        <section className={panel} aria-label="搜索结果">
          {results.length ? (
            <ol className="divide-y divide-[var(--hub-border)]">
              {results.map((result) => (
                <li key={result.id} className="px-5 py-4">
                  <p className="mb-1 text-xs text-[var(--hub-secondary)]">{knowledgeKinds[result.kind]}{result.page ? ` · PDF 第 ${result.page} 页` : result.heading ? ` · ${result.heading}` : ""}</p>
                  <Link href={resultLink(result)} className="inline-flex items-center gap-1.5 break-words font-medium text-[var(--hub-accent)] hover:underline">
                    {result.title} <ArrowUpRight className="size-3.5 shrink-0" />
                  </Link>
                  <p className="mt-1 line-clamp-3 break-words text-sm leading-relaxed">{result.text}</p>
                </li>
              ))}
            </ol>
          ) : <p className="p-5 text-sm text-[var(--hub-secondary)]">没有找到匹配的资料。试试英文术语、缩写或更短的关键词。</p>}
        </section>
      ) : personalOnly && !documents.length ? (
        <p className={`${panel} p-5 text-sm text-[var(--hub-secondary)]`}>你还没有添加资料。</p>
      ) : (
        <div className={kind ? "" : `grid gap-4 ${personalOnly ? "lg:grid-cols-2" : "lg:grid-cols-3"}`}>
          {categories.map((category) => {
            const entries = documents.filter((entry) => entry.kind === category);
            const Icon = icons[category];
            return (
              <section key={category} className={panel}>
                <h2 className="flex items-center gap-2 border-b border-[var(--hub-border)] px-4 py-3 font-serif-cn text-lg font-semibold">
                  <Icon className="size-4 text-[var(--hub-accent)]" aria-hidden />{knowledgeKinds[category]}
                  <span className="ml-auto font-sans text-xs font-normal tabular-nums text-[var(--hub-secondary)]">{entries.length}</span>
                </h2>
                <ul className="divide-y divide-[var(--hub-border)]">
                  {entries.map((entry) => (
                    <li key={entry.id} className="flex min-w-0 items-start justify-between gap-2 px-4 py-2.5">
                      <Link href={knowledgeLink(entry.id)} className="min-w-0 break-words text-sm hover:text-[var(--hub-accent)] hover:underline">{entry.title}</Link>
                      {(entry.paperId && entry._count.chunks > 0 || entry.ownerId && entry.kind === "reference") && <a href={`/api/knowledge/markdown/${encodeURIComponent(entry.paperId || entry.id)}`}
                        className="shrink-0 text-[var(--hub-accent)] hover:underline" aria-label={`下载 ${entry.title} 的 Markdown`}><Download className="size-4" /></a>}
                    </li>
                  ))}
                </ul>
                {category === "paper" && !entries.length && <p className="px-4 py-3 text-sm text-[var(--hub-secondary)]">PDF 解析完成后会自动入库。 <Link href="/app/library" className="text-[var(--hub-accent)] hover:underline">导入文献</Link></p>}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
