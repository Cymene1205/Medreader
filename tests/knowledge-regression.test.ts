// Run with: npx tsx --test tests/knowledge-regression.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { knowledgeLink, knowledgeListLink } from "../src/lib/knowledge/shared";
import { bundledDocuments, dictionary, references } from "../src/lib/knowledge/sources";

test("knowledge links retain filters, query punctuation and result position", () => {
  const filter = { kind: "reference", q: "TRIPOD+AI & 预测" } as const;
  const detail = new URL(knowledgeLink("guide-test", 0, filter), "http://localhost");
  assert.equal(detail.searchParams.get("q"), filter.q);
  assert.equal(detail.searchParams.get("doc"), "guide-test");
  assert.equal(detail.hash, "#part-0");
  detail.searchParams.delete("doc");
  assert.equal(detail.pathname + detail.search, knowledgeListLink(filter));
  assert.equal(knowledgeLink("guide-test"), "/app/knowledge?doc=guide-test");
});

test("bundled knowledge, search and translation use an isolated database", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "medreader-knowledge-"));
  const file = join(dir, "test.db");
  writeFileSync(file, "");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.DATABASE_URL = pathToFileURL(file).href;
  delete process.env.KNOWLEDGE_EMBEDDING_URL;
  execFileSync(process.execPath, [join(process.cwd(), "node_modules", "prisma", "build", "index.js"), "db", "push", "--skip-generate"]);
  const { db } = await import("../src/lib/db");
  const { ensureKnowledge, addPersonalKnowledge } = await import("../src/lib/knowledge/indexing");
  const { searchKnowledge, readerEvidence } = await import("../src/lib/knowledge/search");
  try {
    await ensureKnowledge({ userId: null });
    assert.equal(await db.knowledgeDocument.count(), bundledDocuments.length);
    assert.equal(new Set(references.map((doc) => doc.sourceUrl)).size, references.length);
    for (const term of dictionary) {
      for (const query of term.aliases) {
        const hits = await searchKnowledge(query, { userId: null, kind: "dictionary" });
        assert.ok(hits.some((hit) => hit.documentId === term.id), query);
      }
    }
    for (const [query, ids] of [
      ["eGFR", ["term-egfr"]],
      ["EGFR", ["term-egfr-receptor"]],
      ["HR", ["term-hazard-ratio", "term-heart-rate"]],
      ["sensitivity analysis", ["term-sensitivity-analysis"]],
    ] as const) {
      const { citations } = await readerEvidence(null, null, query, "translation");
      const entries = citations.filter((row) => row.kind === "dictionary");
      assert.deepEqual(entries.map((row) => row.href).sort(), ids.map((id) => knowledgeLink(id, 0)).sort());
    }
    for (const [query, expected] of [
      ["eGFR 是什么？", ["term-egfr"]],
      ["请解释 EGFR", ["term-egfr-receptor"]],
      ["EGFR 与 eGFR 有什么区别？", ["term-egfr", "term-egfr-receptor"]],
    ] as const) {
      const { citations } = await readerEvidence(null, null, query);
      const ids = ["term-egfr", "term-egfr-receptor"].filter((id) =>
        citations.some((row) => row.href === knowledgeLink(id, 0)));
      assert.deepEqual(ids, expected, query);
    }
    const user = await db.user.create({ data: { email: "reader@example.invalid", passwordHash: "unused" } });
    const input = { kind: "dictionary" as const, term: "example", translation: "示例", definition: "", aliases: ["HR"] };
    const id = await addPersonalKnowledge(user.id, input);
    assert.equal(await addPersonalKnowledge(user.id, input), id);
    const mine = await searchKnowledge("HR", { userId: user.id, personalOnly: true });
    assert.deepEqual(mine.map((row) => row.documentId), [id]);
  } finally {
    await db.$disconnect();
  }
});
