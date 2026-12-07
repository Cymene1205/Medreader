import seedCase from "./seed/case-07.json";
import { db } from "@/lib/db";
import type { CnsCaseSeed, CnsQuestion, CnsTrack } from "./types";

const SEED_CASES: CnsCaseSeed[] = [seedCase as unknown as CnsCaseSeed];
const bundledBySlug = new Map(SEED_CASES.map((seed) => [seed.slug, seed]));

// Install missing cases and update older copies without changing saved attempts.
let seedPromise: Promise<void> | undefined;

export function ensureCnsSeeded(): Promise<void> {
  seedPromise ??= seedCases().catch((error) => {
    seedPromise = undefined;
    throw error;
  });
  return seedPromise;
}

function caseData(seed: CnsCaseSeed, version: number) {
  return {
    slug: seed.slug,
    title: seed.title,
    subtitle: seed.subtitle,
    summary: seed.summary,
    estimatedMinutes: seed.estimatedMinutes,
    journal: seed.source.journal,
    sourceJson: JSON.stringify(seed.source),
    backgroundJson: JSON.stringify(seed.background),
    stagesJson: JSON.stringify(seed.stages),
    questionsJson: JSON.stringify(seed.questions),
    tiersJson: JSON.stringify(seed.tiers),
    questionCount: seed.questions.length,
    status: "published",
    version,
  };
}

async function seedCases(): Promise<void> {
  for (const seed of SEED_CASES) {
    const version = seed.version ?? 1;
    try {
      const existing = await db.cnsCase.findUnique({ where: { slug: seed.slug }, select: { version: true } });
      if (existing && existing.version >= version) continue;
      if (existing) {
        // 题库改版：只更新案例内容，学生已有的作答记录（CnsAttempt）保留。
        await db.cnsCase.update({ where: { slug: seed.slug }, data: caseData(seed, version) });
        console.log(`[cns] updated ${seed.slug} to v${version}`);
      } else {
        await db.cnsCase.create({ data: caseData(seed, version) });
      }
    } catch (error) {
      console.warn("[cns] seed failed:", error);
    }
  }
}

const parsedCache = new Map<string, CnsQuestion[]>();

export function parseQuestions(raw: string, slug?: string): CnsQuestion[] {
  const cacheKey = `${slug ?? ""}\u0000${raw}`;
  const cached = parsedCache.get(cacheKey);
  if (cached) return cached;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Apply new teaching metadata to already seeded cases while keeping the saved question content.
    const bundled = bundledBySlug.get(slug ?? "");
    const metadata = new Map(bundled?.questions.map((q) => [q.id, q]));
    const questions = (parsed as CnsQuestion[]).map((q) => ({
      ...q,
      ...(q.kind === "chain_fill" && !q.chainAnswer && Array.isArray(q.answer) ? {
        answer: null, chainAnswer: q.answer.filter((value): value is string => typeof value === "string"),
      } : {}),
      grading: q.grading ?? metadata.get(q.id)?.grading,
      evidence: q.evidence ?? metadata.get(q.id)?.evidence,
    }));
    if (parsedCache.size > 8) parsedCache.clear();
    parsedCache.set(cacheKey, questions);
    return questions;
  } catch {
    return [];
  }
}

export function quickCase(slug: string, questions: CnsQuestion[]) {
  const config = bundledBySlug.get(slug)?.quick;
  if (!config) return null;
  const byId = new Map(questions.map((question) => [question.id, question]));
  const selection = config.questionIds.flatMap((id) => {
    const question = byId.get(id);
    if (!question) return [];
    return [config.reflectionIds?.includes(id) ? { ...question, grading: "reflection" as const } : question];
  });
  return selection.length === config.questionIds.length ? { questions: selection, estimatedMinutes: config.estimatedMinutes } : null;
}

export function questionsForTrack(slug: string, questions: CnsQuestion[], track: CnsTrack) {
  return track === "quick" ? quickCase(slug, questions)?.questions ?? [] : questions;
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
