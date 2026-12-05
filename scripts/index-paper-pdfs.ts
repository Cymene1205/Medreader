import { open } from "node:fs/promises";
import { db } from "@/lib/db";
import { digestPdfFile } from "@/lib/pdf-digest";

async function indexPapers() {
  const papers = await db.paper.findMany({
    where: { pdfIdentity: null, userId: { not: null } },
    select: { id: true, userId: true, filePath: true, parseStatus: true, analysisJson: true },
    orderBy: { createdAt: "asc" },
  });
  const priority = (paper: (typeof papers)[number]) => {
    if (paper.parseStatus === "done") return paper.analysisJson ? 0 : 1;
    return paper.parseStatus === "pending" ? 2 : 3;
  };
  papers.sort((a, b) => priority(a) - priority(b));
  const identityKey = (userId: string, digest: string) => `${userId}/${digest}`;
  const known = new Set((await db.paperPdfIdentity.findMany({ select: { userId: true, pdfDigest: true } }))
    .map(({ userId, pdfDigest }) => identityKey(userId, pdfDigest)));

  let indexed = 0;
  let duplicates = 0;
  let unavailable = 0;
  for (const paper of papers) {
    if (!paper.userId) continue;
    let digest: string;
    try {
      const file = await open(paper.filePath, "r");
      try {
        digest = await digestPdfFile(file);
      } finally {
        await file.close();
      }
    } catch {
      unavailable++;
      continue;
    }

    const key = identityKey(paper.userId, digest);
    if (known.has(key)) {
      duplicates++;
      continue;
    }
    try {
      await db.paperPdfIdentity.create({ data: { paperId: paper.id, userId: paper.userId, pdfDigest: digest } });
      indexed++;
    } catch (error) {
      if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "P2002") throw error;
      duplicates++;
    }
    known.add(key);
  }
  console.log(`已关联 ${indexed} 条论文记录，${duplicates} 条重复记录保留原链接，${unavailable} 条原 PDF 无法读取。`);
}

indexPapers().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
