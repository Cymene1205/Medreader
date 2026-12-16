import { HubTitle } from "../hub-title";
import portal from "../portal.module.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, Highlighter, MessageSquareText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { annotationPageRange } from "@/lib/pdf-annotations";
import { paperLink } from "@/lib/reader-links";

export default async function AnnotationLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login?callbackUrl=/app/annotations");
  const { q: search, type: filter } = await searchParams;
  const q = typeof search === "string" ? search.trim().slice(0, 150) : "";
  const type = filter === "notes" || filter === "highlights" ? filter : "all";
  const rows = await db.pdfAnnotation.findMany({
    where: {
      userId: user.id,
      ...(type === "notes" ? { note: { not: null } } : type === "highlights" ? { note: null } : {}),
      ...(q ? { OR: [{ quote: { contains: q } }, { note: { contains: q } }, { paper: { title: { contains: q } } }] } : {}),
    },
    select: { id: true, rectangles: true, quote: true, note: true, paperId: true, paper: { select: { title: true } } },
    orderBy: { createdAt: "desc" },
  });
  const papers = new Map<string, { title: string; entries: ({ first: number; label: string } & (typeof rows)[number])[] }>();
  for (const row of rows) {
    const range = annotationPageRange(row.rectangles);
    if (!range) continue;
    let group = papers.get(row.paperId);
    if (!group) papers.set(row.paperId, group = { title: row.paper.title, entries: [] });
    group.entries.push({ ...row, ...range });
  }

  return (
    <div className="space-y-5">
      <HubTitle icon={MessageSquareText} title="批注库" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="标注类型" className={portal.filters}>
          {[{ id: "all", label: "全部" }, { id: "notes", label: "批注" }, { id: "highlights", label: "高亮" }].map(({ id, label }) => {
            const query = new URLSearchParams({ type: id });
            if (q) query.set("q", q);
            return <Button key={id} size="sm" variant={type === id ? "secondary" : "ghost"} asChild><Link href={`/app/annotations?${query}`} aria-current={type === id ? "page" : undefined}>{label}</Link></Button>;
          })}
        </nav>
        <form action="/app/annotations" className="flex w-full items-center gap-2 sm:w-auto">
          <input type="hidden" name="type" value={type} />
          <Input type="search" name="q" defaultValue={q} maxLength={150} aria-label="搜索标注" placeholder="搜索论文、摘录或批注" className="bg-background sm:w-64" />
          <Button variant="outline" size="icon" type="submit" aria-label="搜索"><Search /></Button>
        </form>
      </div>
      {papers.size === 0 && <p className={`${portal.panel} p-6 text-sm text-muted-foreground`}>{q ? "没有找到匹配的标注。" : "这里会显示你在原文 PDF 中保存的高亮和批注。"}</p>}
      {Array.from(papers, ([paperId, { title, entries }]) => (
        <section key={paperId} className={`${portal.panel} overflow-hidden`}>
          <h2 className={`${portal.panelTitle} font-serif-cn text-lg font-semibold`}><Link href={paperLink(paperId)} className="hover:underline">{title}</Link></h2>
          <ul className={`${portal.list} divide-y`}>
            {entries.sort((a, b) => a.first - b.first).map((entry) => (
              <li key={entry.id} className="grid items-start gap-2 px-5 py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <Link href={paperLink(paperId, entry.id)} className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--hub-highlight)] px-3 py-1.5 text-xs font-medium text-[var(--hub-accent)] hover:underline">
                  {entry.note ? <MessageSquareText className="size-3.5" /> : <Highlighter className="size-3.5" />}
                  {entry.label} <ArrowUpRight className="size-3" />
                </Link>
                <div className="min-w-0">
                  <blockquote className="whitespace-pre-wrap break-words border-l-2 border-[var(--hub-accent)]/50 pl-3 text-sm leading-6 text-muted-foreground">{entry.quote}</blockquote>
                  {entry.note && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{entry.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
