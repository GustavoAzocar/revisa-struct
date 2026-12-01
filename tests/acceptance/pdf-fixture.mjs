import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";

const A3 = [1190.55, 841.89];
const A4 = [595.28, 841.89];
const INK = rgb(0.09, 0.15, 0.25);
const FAINT = rgb(0.89, 0.93, 0.97);
const STAMP = new Date("2020-01-01T00:00:00Z");

export const sheetTitle = "Prancha de ancoragem";
export const memoryTitle = "Memória de cálculo";
export const quotedLine = "Coeficiente de ajuste: 1,20";
export const quoteRevised = "Coeficiente de ajuste: 1,25";
export const arrow = [[0.36, 0.69], [0.50, 0.725]];
export const cloud = [[0.48, 0.70], [0.69, 0.75]];
export const evidenceBox = [[0.46, 0.67], [0.71, 0.77]];

async function document(revision, revised) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setTitle(`Pacote de aceitação ${revision}`);
  pdf.setAuthor("RevisaStruct");
  pdf.setCreationDate(STAMP);
  pdf.setModificationDate(STAMP);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const labels = [];
  function page({ size, label, title, subtitle }) {
    const p = pdf.addPage(size);
    labels.push(label);
    const text = (value, x, y, points = 16, heading = false) =>
      p.drawText(value, { x, y, size: points, font: heading ? bold : font, color: INK });
    const [w, h] = size;
    p.drawRectangle({ x: 35, y: 35, width: w - 70, height: h - 70, borderColor: INK, borderWidth: 0.7 });
    text(title, 54, h - 92, 28, true);
    text(subtitle, 54, h - 130);
    text(`Exemplo sintético de revisão | ${label} | ${revision}`, 54, 53, 12);
    return { p, text };
  }
  if (revised) page({ size: A4, label: "CAPA", title: "Capa da revisão R01", subtitle: "Duas folhas foram reemitidas." });

  const sheet = page({ size: A3, label: "E-01", title: sheetTitle, subtitle: "Apoio A | Corte B-B" });
  sheet.p.drawRectangle({ x: 420, y: 270, width: 540, height: 210, color: FAINT });
  sheet.p.drawLine({ start: { x: 450, y: 340 }, end: { x: 826, y: 340 }, thickness: 4, color: INK });
  sheet.p.drawLine({ start: { x: 826, y: 340 }, end: { x: 826, y: 430 }, thickness: 4, color: INK });
  sheet.text(revised ? "Ancoragem: 250 mm" : "Cota de ancoragem ausente", 595, 231, 19, true);

  const memory = page({ size: A4, label: "MC-01", title: memoryTitle, subtitle: "Hipóteses e coeficientes" });
  memory.p.drawRectangle({ x: 52, y: 523, width: 488, height: 65, color: FAINT });
  memory.text(revised ? quoteRevised : quotedLine, 65, 544, 22, true);
  memory.text("Valor consolidado em tabela: 1,25", 54, 485);

  pdf.catalog.set(PDFName.of("PageLabels"), pdf.context.obj({
    Nums: labels.flatMap((label, i) => [i, { P: PDFString.of(label) }]),
  }));
  return Buffer.from(await pdf.save());
}

export async function createReviewPdfs() {
  const [original, revised] = await Promise.all([document("R00", false), document("R01", true)]);
  return {
    original: { name: "pacote-r00.pdf", mimeType: "application/pdf", buffer: original },
    revised: { name: "pacote-r01.pdf", mimeType: "application/pdf", buffer: revised },
  };
}
