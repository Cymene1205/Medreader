import type { PaperBlock } from "@/lib/paper-structure";
import { dictionary, type KnowledgePart } from "./sources";

const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const stopWords = new Set([
  "a", "an", "and", "about", "are", "as", "at", "be", "by", "did", "do", "does", "for", "from",
  "how", "in", "is", "it", "of", "on", "or", "study", "that", "the", "this", "to", "was", "were",
  "what", "when", "where", "which", "with", "作者", "文献", "这篇", "论文", "什么", "表示", "介绍", "解释",
]);

export function searchTokens(value: string) {
  const normalized = value.normalize("NFKC").toLowerCase();
  const tokens = new Set<string>();
  for (const match of normalized.matchAll(/[\p{Script=Han}]+|[\p{Script=Latin}\p{N}]+/gu)) {
    const word = match[0];
    if (/^\p{Script=Han}/u.test(word)) {
      for (const { segment } of segmenter.segment(word)) {
        if (segment.length > 1 && !stopWords.has(segment)) tokens.add(segment);
      }
      for (let i = 1; i < word.length; i++) {
        const pair = word.slice(i - 1, i + 1);
        if (!stopWords.has(pair)) tokens.add(pair);
      }
    } else if (word.length > 1 && !stopWords.has(word) && /\p{L}/u.test(word)) {
      tokens.add(word);
      if (word.length > 4 && word.endsWith("s")) tokens.add(word.slice(0, -1));
    }
  }
  return [...tokens];
}

type DictionaryEntry = { id: string; title: string; aliases: readonly string[] };

function indexAliases(entries: readonly DictionaryEntry[]) {
  return entries.flatMap((entry) => entry.aliases.map((alias) => {
    const normalized = alias.normalize("NFKC");
    const literal = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = /\p{Script=Han}/u.test(normalized)
      ? literal
      : `(?<![\\p{Script=Latin}\\p{N}])${literal}(?![\\p{Script=Latin}\\p{N}])`;
    // eGFR（肾功能指标）和 EGFR（受体）只差首字母大小写。
    const caseSensitive = normalized === "eGFR" || /^[A-Z0-9]{2,4}$/.test(normalized);
    return { entry, alias: normalized, regex: new RegExp(pattern, caseSensitive ? "u" : "iu") };
  }));
}

const bundledAliases = indexAliases(dictionary);

export function matchingTerms(query: string, personalTerms: DictionaryEntry[] = [], personalOnly = false) {
  const normalized = query.normalize("NFKC");
  const aliases = indexAliases(personalTerms);
  if (!personalOnly) aliases.push(...bundledAliases);
  const matches = aliases.filter(({ regex }) => regex.test(normalized));
  const terms = new Map<string, DictionaryEntry & { exact: boolean }>();
  for (const { entry, alias } of matches.sort((a, b) => b.alias.length - a.alias.length)) {
    if (!terms.has(entry.id)) terms.set(entry.id, { ...entry, exact: alias.length === normalized.length });
  }
  // Token and vector retrieval can bring back case variants that did not
  // match the question. Keep both entries if both are explicitly mentioned.
  const matchedForms = new Set(matches.map(({ alias }) => alias.toLowerCase()));
  const conflicts = new Set<string>();
  for (const { entry, alias, regex } of aliases) {
    if (!regex.ignoreCase && !terms.has(entry.id) && matchedForms.has(alias.toLowerCase())) {
      conflicts.add(entry.id);
    }
  }
  return { terms: [...terms.values()], conflicts };
}

const MAX_PART = 1400;

function pieces(value: string) {
  const text = value.trim();
  if (!text) return [];
  const parts: string[] = [];
  let start = 0;
  while (start < text.length) {
    const window = text.slice(start, start + MAX_PART);
    let end = window.length;
    if (start + end < text.length) {
      const boundary = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "), window.lastIndexOf("。") + 1);
      if (boundary > MAX_PART * 0.62) end = boundary;
    }
    const part = window.slice(0, end).trim();
    if (part) parts.push(part);
    start += end;
  }
  return parts;
}

function excerpt(value: unknown) {
  return (Array.isArray(value) ? value : [value])
    .filter((part): part is string => typeof part === "string")
    .join("\n");
}

function blockText(block: PaperBlock) {
  if (block.type === "table") {
    const cells = excerpt(block.table_body).replace(/<\/tr>/gi, "\n").replace(/<\/t[dh]>/gi, " | ").replace(/<[^>]*>/g, "");
    return [excerpt(block.table_caption), cells, excerpt(block.table_footnote)].filter(Boolean).join("\n");
  }
  if (block.type === "image" || block.type === "chart") {
    return [excerpt(block.image_caption), excerpt(block.chart_caption)].filter(Boolean).join("\n");
  }
  if (["header", "footer", "page_number"].includes(block.type)) return "";
  return excerpt(block.text);
}

export function markdownParts(markdown: string, hasPageHeadings = false): KnowledgePart[] {
  const parts: KnowledgePart[] = [];
  let heading: string | undefined;
  let page: number | undefined;
  let lines: string[] = [];
  const flush = () => {
    for (const text of pieces(lines.join("\n"))) parts.push({ heading, page, text });
    lines = [];
  };
  for (const line of markdown.split(/\r?\n/)) {
    const title = /^#{1,6}[ \t]+(.+)$/.exec(line)?.[1].trim();
    if (title) {
      flush();
      heading = title.slice(0, 180);
      const pageHeading = hasPageHeadings && /^第\s*(\d+)\s*页$/.exec(title);
      if (pageHeading) page = Number(pageHeading[1]);
    }
    lines.push(line);
  }
  flush();
  return parts;
}

export function paperParts(markdown: string | null, blocksJson: string | null, parsedText: string | null): KnowledgePart[] {
  let blocks: PaperBlock[] = [];
  try {
    const value: unknown = blocksJson ? JSON.parse(blocksJson) : null;
    if (Array.isArray(value)) blocks = value.filter((block) => block && typeof block === "object");
  } catch {
    // Some older PDFs only have Markdown or plain text.
  }

  const parts: KnowledgePart[] = [];
  let heading: string | undefined;
  let page: number | undefined;
  let pending = "";
  const flush = () => {
    for (const text of pieces(pending)) parts.push({ heading, page, text });
    pending = "";
  };
  const append = (text: string) => {
    if (pending && pending.length + text.length > MAX_PART) flush();
    pending = pending ? `${pending}\n\n${text}` : text;
  };
  for (const block of blocks) {
    const text = blockText(block).trim();
    if (!text) continue;
    const blockPage = typeof block.page_idx === "number" && Number.isSafeInteger(block.page_idx) && block.page_idx >= 0
      ? block.page_idx + 1 : undefined;
    if (page !== blockPage || block.text_level) flush();
    page = blockPage;
    if (block.text_level) heading = text.slice(0, 180);
    append(text);
  }
  flush();
  return parts.length ? parts : markdownParts(markdown || parsedText || "", true);
}
