import { paint, ref } from "./review.js";
import { reportWriter } from "./report-layout.js";
import { describeReference } from "./finding-references.js";
import { describeAttribution } from "./authorship.js";
import { findingConversation } from "./finding-conversation.js";
import { reportDetails } from "./report-details.js";
import { releaseCanvas } from "./render-jobs.js";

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

async function appendReport(out, source, review, includeFree) {
  const writer = await reportWriter(out, canvas, png);
  const { paragraph } = writer;
  await paragraph("Documento: " + review.name);
  writer.space(12);
  const free = includeFree ? review.marks.filter(({ findingId }) => findingId === null) : [];
  if (!review.findings.length) {
    await paragraph("Nenhum apontamento nesta revisão.");
    if (!free.length) return;
  }

  const measurement = canvas(1, 1).getContext("2d");
  async function crop(pageNumber, marks) {
    const unavailable = () => paragraph("Recorte indisponível na página " + pageNumber + ".");
    let page, base;
    try {
      page = await source.getPage(pageNumber);
      base = page.getViewport({ scale: 1 });
    } catch {
      await unavailable();
      return;
    }
    const details = reportDetails(measurement, base, marks);
    for (const [i, { bounds, marks: subjects, kind }] of details.entries()) {
      const { left, top, right, bottom } = bounds;
      const width = right - left, height = bottom - top;
      const scale = Math.min(3, 1600 / Math.max(width, height));
      const sheet = canvas(width * scale, height * scale);
      const context = sheet.getContext("2d");
      try {
        try {
          const viewport = page.getViewport({ scale });
          if (!context) throw Error("Não foi possível criar o recorte.");
          await page.render({
            canvasContext: context, viewport, transform: [1, 0, 0, 1, -left * scale, -top * scale],
          }).promise;
        } catch {
          await unavailable();
          continue;
        }
        context.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
        // O cabeçalho identifica o apontamento e deixa o detalhe livre da etiqueta.
        for (const mark of subjects) paint(context, mark, base.width, base.height, { showLabel: false });
        const caption = (kind === "overview" ? "Visão geral" : "Recorte") +
          " da página " + pageNumber + (details.length > 1 ? " · " + (i + 1) + "/" + details.length : "");
        await writer.image(sheet, caption);
      } finally {
        releaseCanvas(sheet);
      }
    }
  }

  const byFinding = groupMarks(review.marks, "findingId");
  for (const finding of review.findings) {
    const marks = byFinding.get(finding.id) ?? [];
    writer.reserve(marks.length ? 195 : 60);
    const heading = [ref(finding.id), "Página " + finding.page];
    if (marks.length === 1) heading.push(marks[0].kind);
    await paragraph([...heading, finding.status].join("  ·  "), true);
    if (!marks.length) await paragraph("Sem marca gráfica neste apontamento.");
    const byPage = groupMarks(marks, "page");
    for (const [page, pageMarks] of byPage) {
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
  if (free.length) {
    writer.reserve(76);
    await paragraph("Marcas livres", true);
    for (const [page, marks] of groupMarks(free, "page")) await crop(page, marks);
  }
}

export async function report(source, review, { includeFree = false } = {}) {
  const out = await window.PDFLib.PDFDocument.create();
  out.setTitle("Relatório de apontamentos");
  await appendReport(out, source, review, includeFree);
  return new Blob([await out.save()], { type: "application/pdf" });
}

export async function annotated(bytes, source, review, { pages, includeFree = false } = {}) {
  const original = await window.PDFLib.PDFDocument.load(bytes);
  const out = pages ? await window.PDFLib.PDFDocument.create() : original;
  let pagePositions;
  if (pages) {
    const copied = await out.copyPages(original, pages.map((page) => page - 1));
    pagePositions = new Map();
    copied.forEach((page, index) => {
      pagePositions.set(pages[index], index);
      out.addPage(page);
    });
  }
  const byPage = groupMarks(review.marks, "page");
  for (const [number, marks] of byPage) {
    const position = pages ? pagePositions.get(number) : number - 1;
    if (position === undefined) continue;
    const page = await source.getPage(number),
      v = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 3000 / Math.max(v.width, v.height));
    const layer = canvas(v.width * scale, v.height * scale),
      ctx = layer.getContext("2d");
    for (const mark of marks) paint(ctx, mark, layer.width, layer.height);
    const img = await out.embedPng(await png(layer)),
      [x, y] = v.convertToPdfPoint(0, v.height);
    out.getPage(position).drawImage(img, {
      x,
      y,
      width: v.width / page.userUnit,
      height: v.height / page.userUnit,
      rotate: window.PDFLib.degrees(page.rotate),
    });
  }
  if (review.findings.length || (includeFree && review.marks.some(({ findingId }) => findingId === null)))
    await appendReport(out, source, review, includeFree);
  if (pages?.length) {
    const { PDFName, PDFHexString } = window.PDFLib;
    const labels = await source.getPageLabels();
    const entries = pages.flatMap((page, index) => [
      index, { P: PDFHexString.fromText(labels?.[page - 1] ?? String(page)) },
    ]);
    if (out.getPageCount() > pages.length) {
      entries.push(pages.length, { S: PDFName.of("D"), P: PDFHexString.fromText("Relatório ") });
    }
    out.catalog.set(PDFName.of("PageLabels"), out.context.obj({ Nums: entries }));
  }
  return new Blob([await out.save()], { type: "application/pdf" });
}
