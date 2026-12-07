import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

const pending = new Map<string, Promise<void>>();

function config() {
  const url = process.env.KNOWLEDGE_EMBEDDING_URL;
  const model = process.env.KNOWLEDGE_EMBEDDING_MODEL;
  if (!url || !model) return null;
  return {
    url,
    model,
    apiKey: process.env.KNOWLEDGE_EMBEDDING_API_KEY,
    version: createHash("sha256").update(JSON.stringify([url, model])).digest("hex"),
  };
}

type EmbeddingConfig = NonNullable<ReturnType<typeof config>>;

function normalizedVector(value: unknown): number[] | null {
  if (!Array.isArray(value) || !value.length || !value.every((x) => typeof x === "number" && Number.isFinite(x))) return null;
  const norm = Math.hypot(...value);
  return norm > 0 && Number.isFinite(norm) ? value.map((x) => x / norm) : null;
}

async function embed(settings: EmbeddingConfig, input: string[]) {
  const response = await fetch(settings.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
    },
    signal: AbortSignal.timeout(3500),
    body: JSON.stringify({ model: settings.model, input }),
  });
  if (!response.ok) throw new Error(`Embeddings HTTP ${response.status}`);
  const payload = await response.json() as { data?: { index: number; embedding: unknown }[] };
  const vectors = input.map((): number[] | null => null);
  for (const row of payload.data ?? []) {
    if (Number.isSafeInteger(row.index) && row.index >= 0 && row.index < input.length) {
      vectors[row.index] = normalizedVector(row.embedding);
    }
  }
  return vectors;
}

type ChunkForEmbedding = { id: number; title: string; heading: string | null; text: string };

function populate(settings: EmbeddingConfig, scopeKey: string, scope: Prisma.Sql) {
  const key = `${settings.version}:${scopeKey}`;
  const job = pending.get(key);
  if (job) return job;
  const newJob = (async () => {
    const rows = await db.$queryRaw<ChunkForEmbedding[]>`
      SELECT c.id, d.title, c.heading, c.text
      FROM KnowledgeChunk c JOIN KnowledgeDocument d ON d.id = c.documentId
      LEFT JOIN Paper p ON p.id = d.paperId
      WHERE ${scope} AND (c.embeddingKey IS NULL OR c.embeddingKey != ${settings.version})
      ORDER BY d.paperId IS NULL, c.id
      LIMIT 24
    `;
    if (!rows.length) return;
    const vectors = await embed(settings, rows.map((row) => [row.title, row.heading, row.text].filter(Boolean).join("\n")));
    await db.$transaction(rows.flatMap((row, index) => {
      const vector = vectors[index];
      return vector ? [db.knowledgeChunk.updateMany({
        where: { id: row.id },
        data: { embedding: JSON.stringify(vector), embeddingKey: settings.version },
      })] : [];
    }));
  })().finally(() => pending.delete(key));
  pending.set(key, newJob);
  return newJob;
}

export async function semanticMatches(query: string, scopeKey: string, scope: Prisma.Sql) {
  const settings = config();
  if (!settings) return [];
  try {
    const [[vector]] = await Promise.all([
      embed(settings, [query]),
      populate(settings, scopeKey, scope).catch(() => undefined),
    ]);
    if (!vector) return [];
    const rows = await db.$queryRaw<{ id: number; embedding: string }[]>`
      SELECT c.id, c.embedding
      FROM KnowledgeChunk c JOIN KnowledgeDocument d ON d.id = c.documentId
      LEFT JOIN Paper p ON p.id = d.paperId
      WHERE ${scope} AND c.embeddingKey = ${settings.version} AND c.embedding IS NOT NULL
    `;
    return rows.flatMap(({ id, embedding }) => {
      const value = JSON.parse(embedding) as number[];
      if (value.length !== vector.length) return [];
      const similarity = value.reduce((sum, n, i) => sum + n * vector[i], 0);
      return similarity >= 0.45 ? [{ id, similarity }] : [];
    }).sort((a, b) => b.similarity - a.similarity).slice(0, 24);
  } catch (error) {
    console.warn("[knowledge] semantic search unavailable:", error instanceof Error ? error.message : String(error));
    return [];
  }
}
