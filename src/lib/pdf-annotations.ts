export const MAX_ANNOTATION_QUOTE = 8000;
export const MAX_ANNOTATION_NOTE = 4000;
export const MAX_ANNOTATION_RECTS = 512;

export type AnnotationRect = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type AnnotationInput = {
  quote: string;
  rectangles: AnnotationRect[];
  note: string | null;
};

export type PdfAnnotation = AnnotationInput & { id: string };

export function annotationPageRange(serialized: string) {
  try {
    const rectangles = JSON.parse(serialized) as AnnotationRect[];
    if (!Array.isArray(rectangles)) return null;
    const pages = rectangles.map((rect) => rect?.page).filter((page) => Number.isInteger(page) && page > 0);
    if (!pages.length) return null;
    const first = Math.min(...pages);
    const last = Math.max(...pages);
    return { first, label: `PDF 第 ${first === last ? first : `${first}–${last}`} 页` };
  } catch {
    return null;
  }
}
