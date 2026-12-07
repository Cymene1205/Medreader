import { db } from "@/lib/db";
import type { ChatMessage } from "@/lib/llm";
import { paperLink, paperPageLink } from "@/lib/reader-links";
import { paperParts, searchTokens } from "./chunks";
import { formatReaderEvidence, readerExcerpt, searchKnowledge } from "./search";
import type { KnowledgePart } from "./sources";

const FIGURE_REFERENCE = /(?:(supplementary\s+|extended\s+data\s+|补充)?(?:\bfig(?:ure)?\.?(?![a-z])|图)\s*[.:：]?\s*(s)?(\d{1,3})(?!\d))/gi;
const LAST_FIGURE = /(?:最后(?:一|1)?\s*(?:张|幅|个)?\s*(?:图|fig(?:ure)?\b)|\b(?:last|final)\s+fig(?:ure)?\b)/i;

function figureNumbers(text: string) {
  return [...new Set([...text.normalize("NFKC").matchAll(FIGURE_REFERENCE)]
    .filter((match) => !match[1] && !match[2]).map((match) => Number(match[3])))];
}

export function chatHistory(messages: unknown): ChatMessage[] {
  if (!Array.isArray(messages)) return [];
  const history: ChatMessage[] = [];
  let budget = 9000;
  for (let i = messages.length - 1; i >= 0 && history.length < 12 && budget > 0; i--) {
    const message = messages[i];
    if ((message?.role !== "user" && message?.role !== "assistant") || typeof message.content !== "string") continue;
    const content = message.content.trim().slice(0, Math.min(2500, budget));
    if (!content) continue;
    history.push({ role: message.role, content });
    budget -= content.length;
  }
  return history.reverse();
}

type StoredFigure = { label: string; caption: string; pageIndex: number };

function figureExcerpts(question: string, parts: KnowledgePart[], figures: StoredFigure[]) {
  const requested = figureNumbers(question).slice(0, 4);
  if (!requested.length && LAST_FIGURE.test(question)) {
    const available = figures.flatMap(({ label }) => figureNumbers(label));
    if (!available.length) {
      for (const part of parts) {
        for (const line of part.text.split("\n")) {
          if (isCaption(line)) available.push(...figureNumbers(line));
        }
      }
    }
    if (available.length) requested.push(Math.max(...available));
  }
  return requested.flatMap((number) => {
    const label = `Figure ${number}`;
    const figure = figures.find((item) => item.label === label);
    const mentions = parts.filter(({ text }) => figureNumbers(text).includes(number));
    const captionPart = mentions.find(({ text }) => text.split("\n")
      .some((line) => isCaption(line) && figureNumbers(line)[0] === number));
    const caption = figure?.caption.trim();
    const page = captionPart?.page ?? (figure?.pageIndex && figure.pageIndex > 0 ? figure.pageIndex : undefined);
    const original = captionPart?.text || caption;
    const heading = `${label} 图注`;
    return [
      ...(original ? [{ page, heading, text: original } satisfies KnowledgePart] : []),
      ...mentions.filter((part) => part !== captionPart).slice(0, 2).map((part) => ({
        ...part, heading: `${label} 正文引用`,
      })),
    ];
  });
}

function isCaption(line: string) {
  return /^[\s*_#]*(?:fig(?:ure)?\.?|图)\s*\d{1,3}\s*(?:[|.：:]|[—–])/i.test(line.normalize("NFKC"));
}

function relevantParts(parts: KnowledgePart[], query: string) {
  const tokens = new Set(searchTokens(query));
  return parts.map((part) => ({
    part,
    score: searchTokens(`${part.heading ?? ""}\n${part.text}`).filter((word) => tokens.has(word)).length,
  })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(({ part }) => part);
}

export async function paperChatEvidence(userId: string | null, paperId: string | null, question: string, query: string, source: string, previousQuestion = "") {
  const search = (options: Parameters<typeof searchKnowledge>[1]) => searchKnowledge(query, options).catch((error) => {
    console.warn("[chat] knowledge search unavailable:", error instanceof Error ? error.message : String(error));
    return [];
  });
  const hasFigureTarget = (text: string) => figureNumbers(text).length > 0 || LAST_FIGURE.test(text);
  const figureQuestion = hasFigureTarget(question) ? question
    : /这(?:张|幅|个)图|该图|图中|上图|子图|面板|\b(?:this|that) figure\b|\bpanel\b/i.test(question) ? previousQuestion : "";
  const asksForFigure = hasFigureTarget(figureQuestion);
  const [references, indexed, paper] = await Promise.all([
    search({ userId, paperId, includePapers: !paperId && !source, limit: 22 }),
    userId && paperId && !asksForFigure ? search({ userId, paperId, kind: "paper", limit: 5 }) : [],
    userId && paperId ? db.paper.findFirst({
      where: { id: paperId, userId, parseStatus: "done" },
      select: { id: true, title: true, markdown: true, blocksJson: true, parsedText: true,
        figures: asksForFigure ? { select: { label: true, caption: true, pageIndex: true } } : false },
    }).catch((error) => {
      console.warn("[chat] saved paper unavailable:", error instanceof Error ? error.message : String(error));
      return null;
    }) : null,
  ]);
  const parts = indexed.length ? [] : paperParts(paper?.markdown || (source || null), paper?.blocksJson ?? null, paper?.parsedText ?? null);
  const exact = asksForFigure ? figureExcerpts(figureQuestion, parts, paper?.figures ?? []) : [];
  const summarizePaper = /总结|概括|梳理|摘要|综述|(?:这篇|本文).{0,8}(?:主要|讲|结论)|summari[sz]e|overview|main (?:finding|result)/i.test(question);
  const matching = exact.length ? exact : relevantParts(parts, query);
  const local = matching.length ? matching : summarizePaper && !asksForFigure ? parts.slice(0, 3) : [];
  const paperExcerpts = paper ? local.map((part) => ({
    kind: "paper" as const,
    title: paper.title,
    label: [part.heading, part.page ? `PDF 第 ${part.page} 页` : ""].filter(Boolean).join(" · "),
    href: part.page ? paperPageLink(paper.id, part.page) : paperLink(paper.id),
    paperId: paper.id, page: part.page, section: part.heading ?? null, quote: part.text.slice(0, 1400),
  })) : [];
  const otherPapers = references.filter((row) => row.kind === "paper").slice(0, 5);
  const evidence = formatReaderEvidence([
    ...paperExcerpts,
    ...(indexed.length ? indexed : otherPapers).map(readerExcerpt),
    ...references.filter((row) => row.kind === "dictionary").slice(0, 3).map(readerExcerpt),
    ...references.filter((row) => row.kind === "reference").slice(0, 2).map(readerExcerpt),
  ]);
  const unlinkedPaper = !paper && source ? local.map(({ text, page, heading }) => ({
    page, section: heading, quote: text.slice(0, 1400),
  })) : [];
  return { ...evidence, unlinkedPaper, hasOpenPaper: Boolean(paperId || source), asksForFigure };
}
