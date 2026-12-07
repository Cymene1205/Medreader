import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Clock, FlaskConical, Lock } from "lucide-react";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { ensureCnsSeeded, parseQuestions, quickCase } from "@/lib/cns/seed";
import { cnsCaseHref, readAttemptState, summarize } from "@/lib/cns/score";

const panel =
  "min-w-0 rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)] p-4 sm:p-5";

export const metadata = {
  title: "CNS 发表指南 · MedReader",
};

export default async function CnsIndexPage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  await ensureCnsSeeded();

  const cases = await db.cnsCase.findMany({
    where: { status: "published" },
    orderBy: { createdAt: "asc" },
  });
  const attempts = await db.cnsAttempt.findMany({
    where: { userId: user.id, caseId: { in: cases.map((c) => c.id) } },
    select: { caseId: true, stateJson: true },
  });
  const byCase = new Map(attempts.map((a) => [a.caseId, a]));

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--hub-accent)]">
          CNS 发表指南
        </p>
        <h1 className="font-serif-cn text-3xl font-semibold sm:text-4xl">像审稿人一样读，像作者一样想</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--hub-secondary)]">
          从研究问题到表型、机制证据和审稿。按章节训练，提交后可查看反馈和原文证据。
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {cases.map((item) => {
          const attempt = byCase.get(item.id);
          const questions = parseQuestions(item.questionsJson, item.slug);
          const chapterCount = new Set(questions.map((question) => question.stage)).size;
          const full = summarize(questions, readAttemptState(attempt?.stateJson));
          const quick = quickCase(item.slug, questions);
          const quickProgress = quick && summarize(quick.questions, readAttemptState(attempt?.stateJson, "quick"));
          const pct = full.total ? Math.round((full.passed / full.total) * 100) : 0;
          return (
            <article key={item.id} className={panel}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-serif-cn text-xl font-semibold leading-snug">{item.title}</h2>
                  {item.subtitle ? (
                    <p className="mt-1 text-sm text-[var(--hub-secondary)]">{item.subtitle}</p>
                  ) : null}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--hub-highlight)] px-2.5 py-1 text-xs font-medium text-[var(--hub-accent)]">
                  <Clock className="size-3" aria-hidden="true" /> {item.estimatedMinutes ? `约 ${item.estimatedMinutes} 分钟` : `${full.total} 题`}
                </span>
              </div>

              {item.summary ? (
                <p className="mt-3 text-sm leading-relaxed text-[var(--hub-secondary)]">{item.summary}</p>
              ) : null}

              <div className="mt-4">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--hub-border)]">
                  <div
                    className="h-full rounded-full bg-[var(--hub-accent-fill)]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs tabular-nums text-[var(--hub-secondary)]">
                  完整案例 · {chapterCount} 章 · {full.total} 题 · {full.finished
                    ? `首次通过率 ${full.accuracy}%`
                    : full.answered > 0 ? `已过 ${full.passed}/${full.total}` : "未开始"}
                </p>
              </div>

              <Link
                href={cnsCaseHref(item.slug, "full")}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--hub-accent)] hover:underline"
              >
                {full.finished ? "查看成就与接收邮件" : full.answered > 0 ? "继续完整案例" : "查看章节"}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              {quick && quickProgress && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hub-border)] pt-3">
                  <p className="text-xs text-[var(--hub-secondary)]">快速体验 · {quickProgress.total} 题 · 约 {quick.estimatedMinutes} 分钟{quickProgress.answered ? ` · 已过 ${quickProgress.passed}/${quickProgress.total}` : ""}</p>
                  <Link href={cnsCaseHref(item.slug, "quick")} className="inline-flex items-center gap-1 text-sm font-medium text-[var(--hub-accent)] hover:underline">
                    {quickProgress.finished ? "查看体验成就" : quickProgress.answered ? "继续体验" : "开始快速体验"}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              )}
            </article>
          );
        })}

        <article className={`${panel} border-dashed`}>
          <div className="flex items-center gap-2 text-[var(--hub-secondary)]">
            <Lock className="size-4" aria-hidden="true" />
            <span className="text-sm font-medium">下一例正在排版</span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[var(--hub-secondary)]">
            新案例将按提问、表型论证、机制论证和总结组织题目，经人工审核后发布。
          </p>
          <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-[var(--hub-secondary)]">
            <FlaskConical className="size-3.5" aria-hidden="true" /> 出题台开发中
          </p>
        </article>
      </div>
    </div>
  );
}
