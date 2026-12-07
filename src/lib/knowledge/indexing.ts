import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { markdownParts, paperParts, searchTokens } from "./chunks";
import type { NewKnowledgeDocument } from "./shared";
import { bundledDocuments, type KnowledgePart } from "./sources";

const INDEX_VERSION = 1;
const jobs = new Map<string, Promise<void>>();
let seedJob: Promise<void> | undefined;

async function saveDocument(document: {
  id: string;
  kind: string;
  title: string;
  paperId?: string;
  sourceUrl?: string;
  ownerId?: string;
  originalText?: string;
  termAliases?: string;
  parts: KnowledgePart[];
}) {
  const { id, kind, title, paperId, sourceUrl, ownerId, originalText, termAliases, parts } = document;
  const data = { id, kind, title, paperId, sourceUrl, ownerId, originalText, termAliases };
  const chunks = parts.map((part, position) => ({
    position,
    heading: part.heading,
    page: part.page,
    text: part.text,
  }));

  await db.$transaction(async (tx) => {
    if (ownerId && await tx.knowledgeDocument.findUnique({ where: { id }, select: { id: true } })) return;
    await tx.knowledgeDocument.upsert({
      where: { id: data.id },
      create: { ...data, version: INDEX_VERSION },
      update: { ...data, version: INDEX_VERSION },
    });
    await tx.knowledgeChunk.deleteMany({ where: { documentId: data.id } });
    if (chunks.length) {
      const saved = await tx.knowledgeChunk.createManyAndReturn({
        data: chunks.map((chunk) => ({ ...chunk, documentId: data.id })),
        select: { id: true, position: true },
      });
      const terms = saved.flatMap(({ id, position }) => {
        const part = parts[position];
        return searchTokens([data.title, part.heading, ...(part.aliases ?? []), part.text].filter(Boolean).join(" "))
          .map((token) => ({ chunkId: id, token }));
      });
      if (terms.length) await tx.knowledgeTerm.createMany({ data: terms });
    }
  }, { timeout: 20000 });
}

export async function addPersonalKnowledge(ownerId: string, input: NewKnowledgeDocument) {
  const id = `personal-${createHash("sha256").update(JSON.stringify([ownerId, input])).digest("hex")}`;
  if (input.kind === "dictionary") {
    const title = `${input.term} · ${input.translation}`;
    const aliases = [...new Set([input.term, input.translation, ...input.aliases])];
    const text = [title, input.aliases.length ? `别名：${input.aliases.join("、")}` : "", input.definition].filter(Boolean).join("\n");
    await saveDocument({ id, ownerId, kind: input.kind, title, termAliases: aliases.join("\n"), parts: [{ text, aliases }] });
  } else {
    await saveDocument({
      id, ownerId, kind: input.kind, title: input.title, sourceUrl: input.sourceUrl || undefined,
      originalText: input.content, parts: markdownParts(input.content),
    });
  }
  return id;
}

function indexBundledDocuments() {
  seedJob ??= (async () => {
    const installed = await db.knowledgeDocument.findMany({
      where: { paperId: null, version: INDEX_VERSION },
      select: { id: true },
    });
    const ids = new Set(installed.map(({ id }) => id));
    for (const document of bundledDocuments) {
      if (!ids.has(document.id)) await saveDocument(document);
    }
  })().catch((error) => {
    seedJob = undefined;
    throw error;
  });
  return seedJob;
}

export function indexPaperKnowledge(paperId: string, force = false) {
  const running = jobs.get(paperId);
  if (running) return running;
  const job = (async () => {
    const paper = await db.paper.findFirst({
      where: { id: paperId, parseStatus: "done", ...(force ? {} : {
        OR: [{ knowledgeDocument: null }, { knowledgeDocument: { version: { not: INDEX_VERSION } } }],
      }) },
      select: { id: true, title: true, markdown: true, blocksJson: true, parsedText: true },
    });
    if (!paper) return;
    await saveDocument({
      id: `paper-${paper.id}`,
      paperId: paper.id,
      kind: "paper",
      title: paper.title,
      parts: paperParts(paper.markdown, paper.blocksJson, paper.parsedText),
    });
  })().finally(() => jobs.delete(paperId));
  jobs.set(paperId, job);
  return job;
}

export type KnowledgeScope = { userId: string | null; paperId?: string | null };

const backfills = new Map<string, Promise<void>>();

/**
 * 论文索引很重（分块 + 15 万级 term 写入），不能挡在页面首屏上。
 * 新论文在解析完成后已由 paper-parse 主动索引，这里只负责给历史论文补索引，
 * 因此放到后台跑：页面先渲染已有内容，下一次访问就能看到补齐的论文。
 */
function backfillPapers(userId: string, paperId?: string | null) {
  const key = `${userId}:${paperId ?? "*"}`;
  const running = backfills.get(key);
  if (running) return running;
  const job = (async () => {
    const pending = await db.paper.findMany({
      where: {
        userId,
        parseStatus: "done",
        ...(paperId ? { id: paperId } : {}),
        OR: [{ knowledgeDocument: null }, { knowledgeDocument: { version: { not: INDEX_VERSION } } }],
      },
      select: { id: true },
    });
    for (const { id } of pending) await indexPaperKnowledge(id);
  })()
    .catch((error) => {
      console.warn("[knowledge] backfill failed:", error instanceof Error ? error.message : String(error));
    })
    .finally(() => backfills.delete(key));
  backfills.set(key, job);
  return job;
}

export async function ensureKnowledge({ userId, paperId }: KnowledgeScope) {
  await indexBundledDocuments();
  if (!userId) return;
  void backfillPapers(userId, paperId);
}

