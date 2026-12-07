import { db } from "@/lib/db";
import { paperPageLink } from "@/lib/reader-links";
import type { CnsQuestion } from "./types";

export async function ownedEvidencePaper(userId: string, paperId: string | null, questions: CnsQuestion[]) {
  if (!paperId || !questions.some((q) => q.evidence?.some((entry) => entry.paperPage))) return null;
  return (await db.paper.findFirst({ where: { id: paperId, userId, parseStatus: "done" }, select: { id: true } }))?.id ?? null;
}

export function questionEvidence(question: CnsQuestion, paperId: string | null) {
  return (question.evidence ?? []).filter(({ href }) => /^https:\/\//i.test(href)).map(({ label, href, paperPage }) => ({
    label,
    href: paperId && paperPage && Number.isSafeInteger(paperPage) && paperPage > 0 ? paperPageLink(paperId, paperPage) : href,
  }));
}

export function answerDisplay(question: CnsQuestion) {
  if (question.kind === "chain_fill") return (question.chainAnswer ?? []).join(" → ");
  if (question.kind === "short_answer") return question.reference;
  const option = question.options.find(({ key }) => key === question.answer);
  return option ? `${option.key}. ${option.text}` : question.answer ?? "";
}
