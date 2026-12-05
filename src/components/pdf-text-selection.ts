import { MAX_ANNOTATION_QUOTE, MAX_ANNOTATION_RECTS, type AnnotationInput } from "@/lib/pdf-annotations";

export function pdfTextSelection(container: HTMLElement) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;

  const range = selection.getRangeAt(0);
  const belongsToTextLayer = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    const layer = element?.closest(".pdf-text-layer");
    return layer && container.contains(layer);
  };
  if (!belongsToTextLayer(range.startContainer) || !belongsToTextLayer(range.endContainer)) return null;

  const quote = selection.toString().trim();
  if (!quote) return null;
  if (quote.length > MAX_ANNOTATION_QUOTE) throw new Error("选中的文字较多，请分段标注");

  const rectangles: AnnotationInput["rectangles"] = [];
  let anchor: DOMRect | undefined;
  for (const layer of container.querySelectorAll(".pdf-text-layer")) {
    if (!range.intersectsNode(layer)) continue;
    const page = layer.closest<HTMLElement>(".pdf-page");
    if (!page) continue;
    const bounds = page.getBoundingClientRect();
    const pageNumber = Number(page.dataset.page);
    if (!bounds.width || !bounds.height) continue;

    // Measure text nodes so a selection across lines or pages only paints selected glyphs.
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    const textRange = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      textRange.setStart(node, node === range.startContainer ? range.startOffset : 0);
      textRange.setEnd(node, node === range.endContainer ? range.endOffset : (node as Text).length);
      if (textRange.collapsed) continue;
      for (const rect of textRange.getClientRects()) {
        const left = Math.max(rect.left, bounds.left);
        const right = Math.min(rect.right, bounds.right);
        const top = Math.max(rect.top, bounds.top);
        const bottom = Math.min(rect.bottom, bounds.bottom);
        if (right <= left || bottom <= top) continue;
        rectangles.push({
          page: pageNumber,
          x: (left - bounds.left) / bounds.width,
          y: (top - bounds.top) / bounds.height,
          width: (right - left) / bounds.width,
          height: (bottom - top) / bounds.height,
        });
        anchor = rect;
        if (rectangles.length > MAX_ANNOTATION_RECTS) throw new Error("选中的文字较多，请分段标注");
      }
    }
  }

  return anchor ? { quote, rectangles, anchor } : null;
}
