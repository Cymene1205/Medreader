export const READER_HOME = "/app/home";

export function paperLink(paperId: string, annotationId?: string) {
  const query = new URLSearchParams({ paperId });
  if (annotationId) query.set("annotationId", annotationId);
  return `/app?${query}`;
}

export function paperPageLink(paperId: string, page: number) {
  return `${paperLink(paperId)}&page=${page}`;
}

export function readerCallback(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return READER_HOME;
  const base = "https://medreader.local";
  try {
    const url = new URL(value, base);
    return url.origin === base && url.pathname !== "/login" ? `${url.pathname}${url.search}${url.hash}` : READER_HOME;
  } catch {
    return READER_HOME;
  }
}
