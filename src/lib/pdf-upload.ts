// Matches the upload body limit in next.config.ts.
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

// Some "PDF downloads" are login or error pages saved with a .pdf suffix.
// Check the same header window as the reading-folder importer before saving.
export function hasPdfHeader(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export const INVALID_PDF_MESSAGE = "文件缺少 PDF 标识，可能保存了网页。请下载论文原件后重新导入。";
