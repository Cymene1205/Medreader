import { HubTitle } from "../hub-title";
import portal from "../portal.module.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, ArrowUpRight, BookOpen, BookOpenCheck, FileText, House, LayoutPanelTop, MessageSquareText } from "lucide-react";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { annotationPageRange } from "@/lib/pdf-annotations";
import { paperLink } from "@/lib/reader-links";
import { cn } from "@/lib/utils";
import styles from "../hub.module.css";

const inProgressHref = "/app/library?view=saved&filter=reading";
const panel = `${portal.panel} p-4 sm:p-5`;

export default async function ReaderHomePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  const [reading, read, notes, recentPapers, latestNote] = await Promise.all([
    db.readingProgress.count({ where: { userId: user.id, readAt: null } }),
    db.readingProgress.count({ where: { userId: user.id, readAt: { not: null } } }),
    db.pdfAnnotation.count({ where: { userId: user.id, note: { not: null } } }),
    db.readingProgress.findMany({
      where: { userId: user.id, readAt: null, paper: { parseStatus: { in: ["done", "pending"] } } },
      select: { paper: { select: { id: true, title: true, parseStatus: true } } },
      orderBy: [{ lastOpenedAt: "desc" }, { documentKey: "asc" }],
      take: 3,
    }),
    db.pdfAnnotation.findFirst({
      where: { userId: user.id, note: { not: null } },
      select: { id: true, paperId: true, rectangles: true, note: true, paper: { select: { title: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);
  const noteLocation = latestNote && annotationPageRange(latestNote.rectangles);
  const overview = [
    { href: inProgressHref, label: "在读", icon: BookOpen, count: reading },
    { href: "/app/library?view=saved&filter=read", label: "已读", icon: BookOpenCheck, count: read },
    { href: "/app/annotations?type=notes", label: "批注", icon: MessageSquareText, count: notes },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      <HubTitle icon={House} title="阅读首页" />
      <nav aria-label="阅读统计" className="grid grid-cols-3 gap-2 sm:gap-3">
        {overview.map(({ href, label, icon: Icon, count }) => (
          <Link key={href} href={href} className={cn(portal.panel, portal.stat)}>
            <Icon aria-hidden="true" />
            <span className="text-sm text-[var(--hub-secondary)]">{label}</span>
            <strong>{count}</strong>
          </Link>
        ))}
      </nav>

      <div className={cn(styles.workbench, "rounded-2xl")}>
        <Link
          href="/app"
          className="group relative z-10 inline-flex min-h-13 items-center justify-center gap-3 rounded-full bg-[var(--hub-accent-fill)] px-7 font-semibold tracking-wide text-[var(--hub-on-accent)] shadow-md transition-shadow hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--hub-accent)] sm:min-h-14 sm:px-9 sm:text-lg"
        >
          <LayoutPanelTop className="size-5" aria-hidden="true" />
          进入工作台
          <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid gap-4 min-[960px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-5">
        <section aria-labelledby="recent-reading-title" className={panel}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="recent-reading-title" className="font-serif-cn text-xl font-semibold">最近阅读</h2>
            <Link href={inProgressHref} className="inline-flex items-center gap-1.5 text-xs text-[var(--hub-secondary)] hover:text-[var(--hub-accent)] hover:underline">
              全部在读 <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          {recentPapers.length ? (
            <ul className="divide-y divide-[var(--hub-border)]">
              {recentPapers.map(({ paper }, index) => (
                <li key={paper.id}>
                  <Link href={paperLink(paper.id)} className={cn(
                    "group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--hub-highlight)]",
                    index === 0 && "rounded-xl bg-[var(--hub-highlight)]",
                  )}>
                    <FileText className="size-4 text-[var(--hub-accent)]" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-serif-cn break-words text-sm font-semibold leading-relaxed sm:text-base">{paper.title}</p>
                      {(index === 0 || paper.parseStatus === "pending") && (
                        <p className="mt-0.5 text-xs text-[var(--hub-accent)]">{paper.parseStatus === "pending" ? "查看解析进度" : "继续阅读"}</p>
                      )}
                    </div>
                    <ArrowRight className="size-4 text-[var(--hub-secondary)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="border-t border-[var(--hub-border)] pt-4">
              <p className="text-sm text-[var(--hub-secondary)]">打开一篇论文后，可以在这里继续阅读。</p>
              <Link href="/app/library" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--hub-accent)] hover:underline">
                浏览文献 <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>

        <section aria-labelledby="recent-note-title" className={panel}>
          <h2 id="recent-note-title" className="mb-3 font-serif-cn text-xl font-semibold">最近批注</h2>
          <div className="space-y-2 border-t border-[var(--hub-border)] pt-3">
            {latestNote ? (
              <>
                {noteLocation && <p className="flex items-center gap-1.5 text-xs text-[var(--hub-secondary)]"><MessageSquareText className="size-3.5" aria-hidden="true" />{noteLocation.label}</p>}
                <p className="line-clamp-1 break-words text-xs text-[var(--hub-secondary)]" title={latestNote.paper.title}>{latestNote.paper.title}</p>
                <p className="line-clamp-3 whitespace-pre-wrap break-words border-l-2 border-[var(--hub-accent)] pl-3 text-sm leading-6">{latestNote.note}</p>
                <Link href={paperLink(latestNote.paperId, latestNote.id)} className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--hub-accent)] hover:underline">
                  跳回原文 <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>
              </>
            ) : <p className="text-sm text-[var(--hub-secondary)]">在论文里选中文字，点「批注」保存。</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
