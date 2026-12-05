export type FolderPdf = { paperId: string } | { file: File };

export async function fetchFolderPdf(name: string, signal: AbortSignal): Promise<FolderPdf> {
  const response = await fetch(`/api/reading-folder?${new URLSearchParams({ file: name })}`, { signal, cache: "no-store" });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "无法打开该 PDF");
  }
  if (response.headers.get("Content-Type")?.includes("application/json")) return response.json();
  return { file: new File([await response.blob()], name, { type: "application/pdf" }) };
}
