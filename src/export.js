import { paint, ref } from "./review.js";
import { reportWriter } from "./report-layout.js";
import { describeReference } from "./finding-references.js";
import { describeAttribution } from "./authorship.js";
import { findingConversation } from "./finding-conversation.js";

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

function groupMarks(marks, key) {
  const groups = new Map();
  for (const mark of marks) {
    const value = mark[key];
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(mark);
  }
  return groups;
}

function detailBounds(preview, marks) {
  let minX = preview.width, minY = preview.height, maxX = 0, maxY = 0;
  for (const mark of marks) {
    for (const [x, y] of mark.points) {
      minX = Math.min(minX, x * preview.width);
      minY = Math.min(minY, y * preview.height);
      maxX = Math.max(maxX, x * preview.width);
      maxY = Math.max(maxY, y * preview.height);
    }
  }
  return {
    left: Math.max(0, Math.floor(minX - 80)),
    top: Math.max(0, Math.floor(minY - 55)),
    right: Math.min(preview.width, Math.ceil(maxX + 100)),
    bottom: Math.min(preview.height, Math.ceil(maxY + 55)),
  };
}

function coversSheet(preview, { left, top, right, bottom }) {
  return left === 0 && top === 0 && right === preview.width && bottom === preview.height;
}

// A mark drawn across the entire sheet still has a detail around its first point.
function partialBounds(preview, mark) {
  const [x, y] = mark.points[0];
  const { width, height } = preview;
  if (width >= height) {
    const span = Math.floor(width * 0.8);
    const left = Math.min(width - span, Math.max(0, Math.round(x * width - span / 2)));
    return { left, top: 0, right: left + span, bottom: height };
  }
  const span = Math.floor(height * 0.8);
  const top = Math.min(height - span, Math.max(0, Math.round(y * height - span / 2)));
  return { left: 0, top, right: width, bottom: top + span };
}

async function appendReport(out, source, review) {
  const writer = await reportWriter(out, canvas, png);
  const { paragraph } = writer;
  await paragraph("Documento: " + review.name);
  writer.space(12);
  if (!review.findings.length) {
    await paragraph("Nenhum apontamento nesta revisão.");
    return;
  }

  let preview;
  let lastPage = 0;
  async function crop(pageNumber, marks) {
    if (lastPage !== pageNumber) {
      const page = await source.getPage(pageNumber),
        base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 1500 / Math.max(base.width, base.height),
      });
      preview = canvas(viewport.width, viewport.height);
      await page.render({
        canvasContext: preview.getContext("2d"),
        viewport,
      }).promise;
      lastPage = pageNumber;
    }

    const bounds = detailBounds(preview, marks);
    const sections = coversSheet(preview, bounds) && marks.length > 1
      ? marks.map((mark) => [mark])
      : [marks];
    for (const section of sections) {
      writer.reserve(145);
      let detail = sections.length === 1 ? bounds : detailBounds(preview, section);
      if (coversSheet(preview, detail)) {
        detail = partialBounds(preview, section[0]);
        await paragraph("Recorte parcial da marca na página " + pageNumber + ".");
      }
      const { left, top, right, bottom } = detail;
      const sheet = canvas(right - left, bottom - top);
      const ctx = sheet.getContext("2d");
      ctx.translate(-left, -top);
      ctx.drawImage(preview, 0, 0);
      for (const mark of section) paint(ctx, mark, preview.width, preview.height);
      await writer.image(sheet);
    }
  }

  const byFinding = groupMarks(review.marks, "findingId");
  for (const finding of review.findings) {
    const marks = byFinding.get(finding.id) ?? [];
    writer.reserve(marks.length ? 195 : 60);
    const heading = [ref(finding.id), "Página " + finding.page];
    if (marks.length === 1) heading.push(marks[0].kind);
    await paragraph([...heading, finding.status].join("  ·  "), true);
    const byPage = groupMarks(marks, "page");
    for (const [page, pageMarks] of byPage) {
      writer.reserve(170);
      if (byPage.size > 1 || page !== finding.page)
        await paragraph("Recorte da página " + page);
      await crop(page, pageMarks);
      for (const mark of pageMarks) {
        if (mark.textAnchor) await paragraph("Trecho citado · " + mark.textAnchor.quote);
      }
    }
    await paragraph("Autor original: " + describeAttribution(finding.author, finding.createdAt));
    if (finding.comment) await paragraph(finding.comment);
    for (const entry of findingConversation(finding)) {
      const attribution = describeAttribution(entry.author, entry.at);
      const origin = entry.sourceFindingId ? " · " + ref(entry.sourceFindingId) : "";
      if (entry.field === "reply") {
        await paragraph("Resposta: " + entry.value);
        await paragraph("Autoria da resposta: " + attribution + origin);
      } else {
        await paragraph("Situação · " + entry.previous + " → " + entry.value + " · " + attribution + origin);
        if (entry.reason) await paragraph("Justificativa · " + entry.reason);
      }
    }
    if (finding.references?.length) {
      writer.reserve(42);
      await paragraph("Referências no PDF", true);
      for (const reference of finding.references) await paragraph(describeReference(reference));
    }
    writer.space(15);
  }
}

export async function report(source, review) {
  const out = await window.PDFLib.PDFDocument.create();
  out.setTitle("Relatório de apontamentos");
  await appendReport(out, source, review);
  return new Blob([await out.save()], { type: "application/pdf" });
}

export async function annotated(bytes, source, review) {
  const out = await window.PDFLib.PDFDocument.load(bytes);
  const byPage = groupMarks(review.marks, "page");
  for (const [number, marks] of byPage) {
    const page = await source.getPage(number),
      v = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 3000 / Math.max(v.width, v.height));
    const layer = canvas(v.width * scale, v.height * scale),
      ctx = layer.getContext("2d");
    for (const mark of marks) paint(ctx, mark, layer.width, layer.height);
    const img = await out.embedPng(await png(layer)),
      [x, y] = v.convertToPdfPoint(0, v.height);
    out.getPage(number - 1).drawImage(img, {
      x,
      y,
      width: v.width / page.userUnit,
      height: v.height / page.userUnit,
      rotate: window.PDFLib.degrees(page.rotate),
    });
  }
  if (review.findings.length) await appendReport(out, source, review);
  return new Blob([await out.save()], { type: "application/pdf" });
}
