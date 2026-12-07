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

export function knowledgeLink(documentId: string, position?: number) {
  return `${KNOWLEDGE_PATH}?doc=${encodeURIComponent(documentId)}${position === undefined ? "" : `#part-${position}`}`;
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
