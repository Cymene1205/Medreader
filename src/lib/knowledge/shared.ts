export type KnowledgeKind = "dictionary" | "reference" | "paper";

export type NewKnowledgeDocument =
  | { kind: "dictionary"; term: string; translation: string; aliases: string[]; definition: string }
  | { kind: "reference"; title: string; content: string; sourceUrl: string };

export const KNOWLEDGE_CONTENT_LIMIT = 120_000;
export const KNOWLEDGE_FILE_LIMIT = KNOWLEDGE_CONTENT_LIMIT * 4;

export type KnowledgeCitation = {
  number: number;
  kind: KnowledgeKind;
  title: string;
  label: string;
  href: string;
  paperId?: string;
  page?: number;
};

export const KNOWLEDGE_PATH = "/app/knowledge";

export const knowledgeKinds: Record<KnowledgeKind, string> = {
  dictionary: "医学英语词典",
  reference: "参考资料",
  paper: "论文",
};

export type KnowledgeFilter = { kind?: KnowledgeKind | "mine"; q?: string };

function knowledgeParams({ kind, q }: KnowledgeFilter = {}) {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (q) params.set("q", q);
  return params;
}

export function knowledgeListLink(filter: KnowledgeFilter) {
  const params = knowledgeParams(filter);
  return params.size ? `${KNOWLEDGE_PATH}?${params}` : KNOWLEDGE_PATH;
}

export function knowledgeLink(documentId: string, position?: number, filter?: KnowledgeFilter) {
  const params = knowledgeParams(filter);
  params.set("doc", documentId);
  const anchor = position === undefined ? "" : `#part-${position}`;
  return `${KNOWLEDGE_PATH}?${params}${anchor}`;
}

export function citedAnswer(answer: string, candidates: KnowledgeCitation[]) {
  const used = new Set<number>();
  const allowed = new Set(candidates.map((citation) => citation.number));
  const text = answer.replace(/【资料\s*(\d+)】/g, (_, id: string) => {
    const number = Number(id);
    if (!allowed.has(number)) return "";
    used.add(number);
    return `【资料${number}】`;
  }).trim();
  return { text, citations: candidates.filter((citation) => used.has(citation.number)) };
}
