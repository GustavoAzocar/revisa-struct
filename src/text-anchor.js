import { clamp } from "./mark-edit.js";

export function validTextAnchor(anchor) {
  return (
    typeof anchor?.quote === "string" &&
    anchor.quote.trim().length > 0 &&
    Array.isArray(anchor.rects) &&
    anchor.rects.length > 0 &&
    anchor.rects.every((rect) => {
      if (!Array.isArray(rect) || rect.length !== 4 ||
          !rect.every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
        return false;
      const [left, top, right, bottom] = rect;
      return left < right && top < bottom;
    })
  );
}

export function textAnchorGeometry(quote, rectangles, page) {
  if (!quote.trim() || !(page.width > 0 && page.height > 0)) return null;
  const x = (value) => clamp((value - page.left) / page.width);
  const y = (value) => clamp((value - page.top) / page.height);
  const rects = [];
  let left = 1;
  let top = 1;
  let right = 0;
  let bottom = 0;
  for (const rect of rectangles) {
    const x1 = x(rect.left);
    const y1 = y(rect.top);
    const x2 = x(rect.right);
    const y2 = y(rect.bottom);
    if (!(x1 < x2 && y1 < y2)) continue;
    rects.push([x1, y1, x2, y2]);
    left = Math.min(left, x1);
    top = Math.min(top, y1);
    right = Math.max(right, x2);
    bottom = Math.max(bottom, y2);
  }
  return rects.length
    ? { points: [[left, top], [right, bottom]], textAnchor: { quote, rects } }
    : null;
}

export function textRange(selection, layer) {
  if (!layer || !selection || selection.isCollapsed || selection.rangeCount !== 1)
    return null;
  const range = selection.getRangeAt(0);
  return layer.contains(range.startContainer) && layer.contains(range.endContainer)
    ? range : null;
}

export function selectedTextGeometry(selection, layer, page) {
  const range = textRange(selection, layer);
  if (!range) return null;
  const quote = selection.toString().trim();
  if (!quote) return null;
  const document = layer.ownerDocument;
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const piece = document.createRange();
  const rectangles = [];
  // Measure only selected text nodes. A range across spans can also return
  // rectangles for whole containers, which would paint unselected space.
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (start >= end || !node.data.slice(start, end).trim()) continue;
    piece.setStart(node, start);
    piece.setEnd(node, end);
    for (const rect of piece.getClientRects()) rectangles.push(rect);
  }
  return textAnchorGeometry(quote, rectangles, page);
}
