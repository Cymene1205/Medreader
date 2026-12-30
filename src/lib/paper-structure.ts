export type PaperBlock = {
  type: string; // text | image | table | equation | chart | header | footer | page_number | page_footnote | ref_text
  text?: string;
  text_level?: number; // 1-6 for headings
  text_format?: unknown;
  content?: unknown;
  img_path?: string;
  image_kind?: "crop" | "page";
  // Normalized PDF page coordinates for local blocks, origin at top left.
  bbox?: [number, number, number, number];
  page_idx?: number; // 0-indexed
  table_body?: string; // HTML
  table_caption?: string;
  table_footnote?: string;
  // Older stored blocks may have multiple panel labels and a caption.
  chart_caption?: string[];
  chart_footnote?: string[];
  image_caption?: string[];
  image_footnote?: string[];
};

export type ParsedPaper = {
  markdown: string;
  blocks: PaperBlock[];
  imagesDir: string | null; // absolute path to extracted images dir
  pageCount: number;
};

export function markdownToPlainText(md: string): string {
  return (
    md
      // Remove image syntax
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "[图片]")
      // Remove link syntax, keep text
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Remove bold/italic
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/__([^_]+)__$/g, "$1")
      // Remove heading markers
      .replace(/^#{1,6}\s+/gm, "")
      // Remove code blocks
      .replace(/```[\s\S]*?```/g, "[代码块]")
      // Remove inline code
      .replace(/`([^`]+)`/g, "$1")
      // Remove blockquotes
      .replace(/^>\s+/gm, "")
      // Collapse multiple blank lines
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}
