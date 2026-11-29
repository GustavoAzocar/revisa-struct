import { paint, ref } from "./review.js";

function canvas(width, height) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(width);
  c.height = Math.ceil(height);
  return c;
}
const png = (c) =>
  new Promise((resolve, reject) =>
    c.toBlob(
      (b) =>
        b
          ? resolve(b.arrayBuffer())
          : reject(Error("Falha ao gerar a imagem.")),
      "image/png",
    ),
  );

async function appendReport(out, source, items) {
  // Embedded image pages retain arbitrary Unicode comments and their original line breaks.
  let sheet, ctx, y;
  function newPage() {
    sheet = canvas(1000, 1414);
    ctx = sheet.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1000, 1414);
    ctx.fillStyle = "#a43119";
    ctx.font = "bold 32px sans-serif";
    ctx.fillText("RevisaStruct · Apontamentos", 64, 78);
    ctx.fillStyle = "#27241f";
    ctx.font = "22px sans-serif";
    y = 132;
  }
  async function flush() {
    const img = await out.embedPng(await png(sheet));
    out
      .addPage([595, 842])
      .drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
    newPage();
  }
  async function line(s) {
    if (y > 1340) await flush();
    ctx.fillText(s, 64, y);
    y += 32;
  }
  async function paragraph(s) {
    for (const segment of s.split(/\r?\n/)) {
      let row = "";
      for (const word of segment.split(/\s+/)) {
        if (row && ctx.measureText(row + " " + word).width > 870) {
          await line(row);
          row = "";
        }
        for (const ch of word) {
          if (ctx.measureText(row + ch).width > 870) {
            await line(row);
            row = "";
          }
          row += ch;
        }
        row += " ";
      }
      await line(row.trimEnd());
    }
  }
  newPage();
  let lastPage = 0,
    preview;
  for (const item of items) {
    if (y > 1050) await flush();
    await line(
      ref(item.id) +
        "  ·  Página " +
        item.page +
        "  ·  " +
        item.kind +
        "  ·  " +
        item.status,
    );
    if (lastPage !== item.page) {
      const page = await source.getPage(item.page),
        base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 1500 / Math.max(base.width, base.height),
      });
      preview = canvas(viewport.width, viewport.height);
      await page.render({ canvasContext: preview.getContext("2d"), viewport })
        .promise;
      lastPage = item.page;
    }
    const sample = canvas(preview.width, preview.height),
      sc = sample.getContext("2d");
    sc.drawImage(preview, 0, 0);
    paint(sc, item, sample.width, sample.height);
    const xs = item.points.map((p) => p[0] * sample.width),
      ys = item.points.map((p) => p[1] * sample.height);
    const range = (values) =>
      values.reduce(
        ([a, b], v) => [Math.min(v, a), Math.max(v, b)],
        [Infinity, -Infinity],
      );
    const [x1, x2] = range(xs),
      [y1, y2] = range(ys);
    const left = Math.max(0, x1 - 80),
      top = Math.max(0, y1 - 55);
    const w = Math.min(sample.width - left, x2 + 100 - left),
      h = Math.min(sample.height - top, y2 + 55 - top);
    const scale = Math.min(850 / w, 160 / h, 1.4);
    ctx.drawImage(sample, left, top, w, h, 64, y, w * scale, h * scale);
    y += h * scale + 30;
    if (item.author) await paragraph("Autor: " + item.author);
    if (item.comment) await paragraph(item.comment);
    if (item.reply) await paragraph("Resposta: " + item.reply);
    y += 22;
  }
  if (items.length) await flush();
}

export async function annotated(bytes, source, review) {
  const out = await window.PDFLib.PDFDocument.load(bytes);
  const byPage = new Map();
  for (const item of review.items) {
    if (!byPage.has(item.page)) byPage.set(item.page, []);
    byPage.get(item.page).push(item);
  }
  for (const [number, items] of byPage) {
    const page = await source.getPage(number),
      v = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 3000 / Math.max(v.width, v.height));
    const layer = canvas(v.width * scale, v.height * scale),
      ctx = layer.getContext("2d");
    for (const item of items) paint(ctx, item, layer.width, layer.height);
    const img = await out.embedPng(await png(layer)),
      [x, y] = v.convertToPdfPoint(0, v.height);
    out
      .getPage(number - 1)
      .drawImage(img, {
        x,
        y,
        width: v.width / page.userUnit,
        height: v.height / page.userUnit,
        rotate: window.PDFLib.degrees(page.rotate),
      });
  }
  await appendReport(out, source, review.items);
  return new Blob([await out.save()], { type: "application/pdf" });
}
