import type {
  CnsCaseSeed,
  CnsPublicQuestion,
  CnsQuestion,
  CnsStage,
  CnsTier,
} from "./types";

/** 剥离答案与解析，只下发可公开的字段 */
export function toPublicQuestion(q: CnsQuestion): CnsPublicQuestion {
  const { id, stage, kind, title, lead, embed, data, image, stem, options, wordbank, slots, grading } = q;
  return { id, stage, kind, title, lead, embed, data, image, stem, options, wordbank, slots, grading };
}

export type PublicCasePayload = {
  slug: string;
  title: string;
  subtitle: string;
  summary: string;
  estimatedMinutes: number;
  background: CnsCaseSeed["background"];
  stages: CnsStage[];
  tiers: CnsTier[];
  questions: CnsPublicQuestion[];
  sourceVisible: boolean;
};

/**
 * 案例整体下发。source（期刊/标题/作者）默认不下发，
 * 由结算页的 /api/cns/answer(finished) 或单独接口揭晓。
 */
export function toPublicCase(args: {
  slug: string;
  title: string;
  subtitle: string | null;
  summary: string | null;
  estimatedMinutes: number | null;
  backgroundJson: string;
  stagesJson: string;
  tiersJson: string;
  questions: CnsQuestion[];
  revealSource?: boolean;
}): PublicCasePayload {
  return {
    slug: args.slug,
    title: args.title,
    subtitle: args.subtitle ?? "",
    summary: args.summary ?? "",
    estimatedMinutes: args.estimatedMinutes ?? 60,
    background: safeParse(args.backgroundJson, { blocks: [], paradox: "" }),
    stages: safeParse<CnsStage[]>(args.stagesJson, []),
    tiers: safeParse<CnsTier[]>(args.tiersJson, []),
    questions: args.questions.map(toPublicQuestion),
    sourceVisible: Boolean(args.revealSource),
  };
}

function safeParse<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}
