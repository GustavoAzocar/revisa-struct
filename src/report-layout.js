const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 42;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const BODY_SIZE = 12;
export const reportImageWidth = CONTENT_WIDTH;
export const reportImageHeight = 220;
const TITLE = "RevisaStruct · Apontamentos";
const graphemes = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

async function loadFont(weight) {
  const response = await fetch("/vendor/pdfjs/standard_fonts/LiberationSans-" + weight + ".ttf");
  if (!response.ok) throw Error("Falha ao carregar a fonte do relatório.");
  return response.arrayBuffer();
}

function wrap(text, measure) {
  const rows = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n")) {
    const firstRow = rows.length;
    let row = "";
    for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
      if (measure(row + token) <= CONTENT_WIDTH) {
        row += token;
        continue;
      }
      if (row.trim()) rows.push(row.trimEnd());
      row = "";
      if (!token.trim()) continue;
      if (measure(token) <= CONTENT_WIDTH) {
        row = token;
        continue;
      }
      const parts = graphemes
        ? Array.from(graphemes.segment(token), ({ segment }) => segment)
        : token;
      for (const segment of parts) {
        if (row && measure(row + segment) > CONTENT_WIDTH) {
          rows.push(row);
          row = "";
        }
        row += segment;
      }
    }
    if (row.trimEnd() || rows.length === firstRow) rows.push(row.trimEnd());
  }
  return rows;
}

export async function reportWriter(out, canvas, png) {
  const { rgb } = window.PDFLib;
  const ink = rgb(0.153, 0.141, 0.122);
  const accent = rgb(0.643, 0.192, 0.098);
  const [{ default: fontkit }, regularBytes, boldBytes] = await Promise.all([
    import("@pdf-lib/fontkit"),
    loadFont("Regular"),
    loadFont("Bold"),
  ]);
  out.registerFontkit(fontkit);
  const regular = await out.embedFont(regularBytes, { subset: true });
  const bold = await out.embedFont(boldBytes, { subset: true });
  const characterSets = new Map(
    [regular, bold].map((font) => [font, new Set(font.getCharacterSet())]),
  );
  let page, cursor, fallback;

  function newPage() {
    page = out.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    page.drawText(TITLE, { x: MARGIN, y: 786, size: 19, font: bold, color: accent });
    cursor = 757;
  }

  function reserve(height) {
    if (cursor - height < MARGIN) newPage();
  }

  function supports(font, text) {
    const characters = characterSets.get(font);
    return [...text].every((char) => characters.has(char.codePointAt(0)));
  }

  function fallbackContext() {
    fallback ??= canvas(1, 1).getContext("2d");
    return fallback;
  }

  function canvasFont(size, emphasized) {
    return (emphasized ? "bold " : "") + size + "px sans-serif";
  }

  async function rasterLine(text, size, emphasized, width, lineHeight) {
    const scale = 2;
    const imageWidth = Math.min(CONTENT_WIDTH, Math.ceil(width) + 2);
    const sheet = canvas(imageWidth * scale, lineHeight * scale);
    const ctx = sheet.getContext("2d");
    ctx.font = canvasFont(size * scale, emphasized);
    ctx.fillStyle = "#27241f";
    ctx.fillText(text, 0, size * scale, imageWidth * scale);
    const image = await out.embedPng(await png(sheet));
    page.drawImage(image, {
      x: MARGIN,
      y: cursor - lineHeight,
      width: imageWidth,
      height: lineHeight,
    });
  }

  async function paragraph(text, emphasized = false) {
    const size = emphasized ? 13 : BODY_SIZE;
    const lineHeight = size + 6;
    const font = emphasized ? bold : regular;
    const measure = (row) => {
      if (supports(font, row)) return font.widthOfTextAtSize(row, size);
      const ctx = fallbackContext();
      ctx.font = canvasFont(size, emphasized);
      return ctx.measureText(row).width;
    };
    for (const row of wrap(text.normalize("NFC"), measure)) {
      reserve(lineHeight);
      if (row) {
        if (supports(font, row)) {
          const fitted = Math.min(size, size * CONTENT_WIDTH / measure(row));
          page.drawText(row, { x: MARGIN, y: cursor - size, size: fitted, font, color: ink });
        } else {
          await rasterLine(row, size, emphasized, measure(row), lineHeight);
        }
      }
      cursor -= lineHeight;
    }
  }

  async function image(sheet, caption) {
    const image = await out.embedPng(await png(sheet));
    const scale = Math.min(reportImageWidth / image.width, reportImageHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    reserve(height + 38);
    await paragraph(caption);
    page.drawImage(image, { x: MARGIN, y: cursor - height, width, height });
    cursor -= height + 16;
  }

  newPage();
  return {
    paragraph,
    image,
    reserve,
    space: (height) => { cursor -= height; },
  };
}
