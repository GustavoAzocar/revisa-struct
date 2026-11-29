// All dimensions are relative to the shorter side of the displayed sheet.
function boxSize(width, height, x, y) {
  const shortSide = Math.min(width, height);
  return [(x * shortSide) / width, (y * shortSide) / height];
}

export function minimumCalloutBox(width, height) {
  return boxSize(width, height, 0.16, 0.08);
}

export function createCalloutBox([x, y], width, height, besideTip = false) {
  const [boxWidth, boxHeight] = boxSize(width, height, 0.30, 0.10);
  const [gap] = boxSize(width, height, 0.025, 0.025);
  if (besideTip) x = x + boxWidth + gap <= 1 ? x + gap : x - boxWidth - gap;
  const left = Math.max(0, Math.min(x, 1 - boxWidth));
  const top = Math.max(0, Math.min(y, 1 - boxHeight));
  return [[left, top], [Math.min(1, left + boxWidth), Math.min(1, top + boxHeight)]];
}

const graphemes = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

export function wrapCalloutText(text, width, measure) {
  const rows = [];
  for (const paragraph of text.normalize("NFC").split(/\r\n?|\n/)) {
    let row = "";
    for (const word of paragraph.match(/\S+/gu) ?? []) {
      const candidate = row ? row + " " + word : word;
      if (measure(candidate) <= width) {
        row = candidate;
        continue;
      }
      if (row) rows.push(row);
      row = "";
      if (measure(word) <= width) {
        row = word;
        continue;
      }
      const glyphs = graphemes
        ? Array.from(graphemes.segment(word), ({ segment }) => segment)
        : word;
      for (const glyph of glyphs) {
        if (row && measure(row + glyph) > width) {
          rows.push(row);
          row = "";
        }
        row += glyph;
      }
    }
    rows.push(row);
  }
  return rows;
}
