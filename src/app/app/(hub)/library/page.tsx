import { HubTitle } from "../hub-title";
import portal from "../portal.module.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FileText, FolderOpen } from "lucide-react";
import { LibraryFolder } from "@/components/library-folder";
import { SavedReadingAction } from "@/components/saved-reading-action";
import { Button } from "@/components/ui/button";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { paperLink } from "@/lib/reader-links";

const paperFields = { id: true, title: true, parseStatus: true, createdAt: true } as const;

async function savedPapers(userId: string) {
  const [indexed, progress] = await Promise.all([
    db.paperPdfIdentity.findMany({ where: { userId }, select: { pdfDigest: true, paper: { select: paperFields } } }),
    db.readingProgress.findMany({ where: { userId }, select: { documentKey: true, lastOpenedAt: true, readAt: true, paper: { select: paperFields } } }),
  ]);
  type LibraryPaper = (typeof progress)[number]["paper"] & { lastOpenedAt: Date | null; readAt: Date | null };
  const papers = new Map<string, LibraryPaper>(progress.map((entry) => [entry.documentKey, { ...entry.paper, lastOpenedAt: entry.lastOpenedAt, readAt: entry.readAt }]));
  for (const item of indexed) {
    if (!papers.has(item.pdfDigest)) papers.set(item.pdfDigest, { ...item.paper, lastOpenedAt: null, readAt: null });
  }
  if (!indexed.length) {
    const owned = await db.paper.findMany({ where: { userId }, select: paperFields });
    const listed = new Set(Array.from(papers.values(), (paper) => paper.id));
    for (const paper of owned) {
      if (!listed.has(paper.id)) papers.set(paper.id, { ...paper, lastOpenedAt: null, readAt: null });
    }
  }
  return Array.from(papers.values()).sort((a, b) => (b.lastOpenedAt ?? b.createdAt).getTime() - (a.lastOpenedAt ?? a.createdAt).getTime());
}

function statusLabel(paper: { parseStatus: string; readAt: Date | null; lastOpenedAt: Date | null }) {
  if (paper.parseStatus === "pending") return "解析中";
  if (paper.parseStatus === "error") return "解析失败";
  if (paper.readAt) return "已读";
  return paper.lastOpenedAt ? "在读" : "已解析";
}

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ view?: string; filter?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login?callbackUrl=/app/library");
  const params = await searchParams;
  const showSaved = params.view === "saved";
  const filter = params.filter === "read" || params.filter === "reading" ? params.filter : "all";
  const saved = showSaved ? (await savedPapers(user.id)).filter((paper) => {
    if (filter === "read") return Boolean(paper.readAt);
    if (filter === "reading") return paper.lastOpenedAt && !paper.readAt;
    return true;
  }) : [];

  return (
    <div className="space-y-5">
      <HubTitle icon={FolderOpen} title="文献" />
      <nav aria-label="文献来源" className={portal.filters}>
        <Button size="sm" variant={showSaved ? "ghost" : "secondary"} asChild><Link href="/app/library" aria-current={!showSaved ? "page" : undefined}>文献文件夹</Link></Button>
        <Button size="sm" variant={showSaved ? "secondary" : "ghost"} asChild><Link href="/app/library?view=saved" aria-current={showSaved ? "page" : undefined}>阅读记录</Link></Button>
      </nav>
      {showSaved ? (
        <section className="space-y-4" aria-label="阅读记录">
          <nav aria-label="阅读状态" className={portal.filters}>
            {[{ id: "all", label: "全部" }, { id: "reading", label: "在读" }, { id: "read", label: "已读" }].map(({ id, label }) => (
              <Button key={id} size="sm" variant={filter === id ? "outline" : "ghost"} asChild><Link href={`/app/library?view=saved&filter=${id}`} aria-current={filter === id ? "page" : undefined}>{label}</Link></Button>
            ))}
          </nav>
          {saved.length ? (
            <ul className={`${portal.panel} ${portal.list} divide-y overflow-hidden`}>
              {saved.map((paper) => (
                <li key={paper.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <Link href={paperLink(paper.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 hover:bg-muted">
                    <FileText className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 break-words text-sm font-medium">{paper.title}</span>
                    <span className="shrink-0 rounded-full bg-[var(--hub-highlight)] px-2.5 py-1 text-xs text-[var(--hub-accent)]">{statusLabel(paper)}</span>
                  </Link>
                  {paper.parseStatus === "done" && <SavedReadingAction paperId={paper.id} read={Boolean(paper.readAt)} />}
                </li>
              ))}
            </ul>
          ) : <p className={`${portal.panel} p-6 text-sm text-muted-foreground`}>{filter === "read" ? "还没有标为已读的论文。" : filter === "reading" ? "还没有在读的论文。" : "导入 PDF 后，阅读记录会显示在这里。"}</p>}
        </section>
      ) : <LibraryFolder />}
    </div>
  );
}
