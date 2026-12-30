import { parseLocalPdf } from "./pdf-local";
import { db } from "@/lib/db";
import { indexPaperKnowledge } from "@/lib/knowledge/indexing";
import { markdownToPlainText } from "@/lib/paper-structure";

const state = globalThis as typeof globalThis & { medreaderJobs?: Map<string, Promise<void>> };
const jobs = (state.medreaderJobs ??= new Map<string, Promise<void>>());
export function ensurePaperParsing(paperId: string, filePath: string): Promise<void> {
  const existing = jobs.get(paperId);
  if (existing) return existing;
  const job = db.paper
    .findUnique({ where: { id: paperId }, select: { parseStatus: true, filePath: true } })
    .then((paper) => {
      if (paper?.parseStatus === "pending" && paper.filePath === filePath) {
        return parsePdfBackground(paperId, filePath);
      }
    })
    .finally(() => jobs.delete(paperId));
  jobs.set(paperId, job);
  return job;
}

async function parsePdfBackground(paperId: string, filePath: string): Promise<void> {
  try {
    await db.paper.update({ where: { id: paperId }, data: { parseMessage: "正在本地提取段落和图表" } });
    const result = await parseLocalPdf(filePath);
    // Persist the full result before dependent figure/citation extraction.
    // Keep pending until dependent work is finished.
    console.log(`[upload] paper=${paperId} stage=save-result`);
    await db.paper.update({
      where: { id: paperId },
      data: {
        markdown: result.markdown,
        blocksJson: JSON.stringify(result.blocks),
        imagesDir: result.imagesDir,
        pageCount: result.pageCount,
        parsedText: markdownToPlainText(result.markdown),
      },
    });

    // Extract figures + citations BEFORE marking the paper as "done".
    //
    // Why order matters:
    //   The frontend polls /api/paper/[id] and, on parseStatus="done",
    //   immediately fetches /api/figures. If we set "done" first and then
    //   run extractAndStoreFigures, the frontend sees "done" + empty
    //   figures array and marks figuresStatus="idle" — never retrying.
    //   Result: figures never appear until the user manually refreshes.
    //
    // By extracting first and only then flipping parseStatus to "done",
    // the frontend's first figures fetch will see the full list.
    // Extraction is pure-code (no LLM), takes <2s for a typical paper.
    const warnings: string[] = [];
    try {
      const { extractAndStoreFigures } = await import("@/lib/extract-figures");
      const figCount = await extractAndStoreFigures(paperId, result.blocks, result.imagesDir);
      console.log(`[upload] extracted ${figCount} figures for paper ${paperId}`);
    } catch (e) {
      warnings.push("图表索引未完成");
      console.warn(`[upload] extractAndStoreFigures failed (non-fatal) for ${paperId}:`, e);
    }
    try {
      const { buildCitationsAndStore } = await import("@/lib/align-citations");
      const cites = await buildCitationsAndStore(paperId);
      console.log(`[upload] stored ${cites.length} citations for paper ${paperId}`);
    } catch (e) {
      warnings.push("引用索引未完成");
      console.warn(`[upload] buildCitationsAndStore failed (non-fatal) for ${paperId}:`, e);
    }

    // Now flip parseStatus to "done" — frontend will see done + figures
    // already populated.
    await db.paper.update({
      where: { id: paperId },
      data: {
        parseStatus: "done",
        parseMessage: warnings.length ? [result.message, ...warnings, "请核对原文"].join("，") : result.message,
      },
    });
  } catch (e) {
    console.warn("[upload] Local parsing failed", paperId, e);
    await db.paper.update({
      where: { id: paperId },
      data: { parseStatus: "error", parseMessage: "解析未完成，可继续查看 PDF 原文或重新导入。" },
    });
    return;
  }
  await indexPaperKnowledge(paperId, true).catch((error) => {
    console.warn(`[knowledge] failed to index ${paperId}:`, error);
  });
}
