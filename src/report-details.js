import { paintedMarkBounds } from "./review.js";
import { reportImageHeight, reportImageWidth } from "./report-layout.js";

function union(a, b) {
  return {
    left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom),
  };
}

function interval(start, end, size, margin) {
  const length = Math.min(size, Math.max(end - start + 2 * margin, 2 * margin + 72));
  const offset = Math.min(size - length, Math.max(0, (start + end - length) / 2));
  return [Math.floor(offset), Math.min(size, Math.ceil(offset + length))];
}

function frame(bounds, page, margin) {
  const [left, right] = interval(bounds.left, bounds.right, page.width, margin);
  const [top, bottom] = interval(bounds.top, bounds.bottom, page.height, margin);
  return { left, top, right, bottom };
}

function detailPoints(mark) {
  if (mark.kind === "Chamada") {
    const [start, [left, top], [right, bottom]] = mark.points;
    return [start, [left, top], [(left + right) / 2, (top + bottom) / 2], [right, bottom]];
  }
  if (mark.textAnchor) {
    const { rects } = mark.textAnchor;
    return [rects[0].slice(0, 2), rects.at(-1).slice(2)];
  }
  return [mark.points[0], mark.points.at(-1)];
}

export function reportDetails(ctx, page, marks) {
  const shortSide = Math.min(page.width, page.height);
  const margin = Math.min(48, Math.max(12, shortSide * .028));
  const labelSize = 11 * Math.max(.65, shortSide / 680);
  const readable = ({ left, top, right, bottom }) =>
    labelSize * Math.min(reportImageWidth / (right - left), reportImageHeight / (bottom - top)) >= 8;

  const groups = [];
  for (const mark of marks) {
    const bounds = paintedMarkBounds(ctx, mark, page.width, page.height);
    const group = groups.find((g) => readable(frame(union(g.bounds, bounds), page, margin)));
    if (!group) groups.push({ bounds, marks: [mark] });
    else {
      group.bounds = union(group.bounds, bounds);
      group.marks.push(mark);
    }
  }

  return groups.flatMap((group) => {
    const box = frame(group.bounds, page, margin);
    if (readable(box)) return [{ bounds: box, marks: group.marks, kind: "detail" }];
    const [mark] = group.marks;
    const details = [{ bounds: box, marks: group.marks, kind: "overview" }];
    for (const [x, y] of detailPoints(mark)) {
      const px = x * page.width, py = y * page.height;
      const duplicate = details.slice(1).some(({ bounds }) =>
        px >= bounds.left && px <= bounds.right && py >= bounds.top && py <= bounds.bottom);
      if (duplicate) continue;
      const extent = labelSize * 2;
      const focus = { left: px - extent, top: py - extent, right: px + extent, bottom: py + extent };
      details.push({ bounds: frame(focus, page, margin), marks: [mark], kind: "detail" });
    }
    return details;
  });
}
