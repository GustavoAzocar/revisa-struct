import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const epoch = new Date("2020-01-01T00:00:00Z");
const ink = rgb(.12, .17, .25), line = rgb(.31, .39, .55);
const A4 = [595.28, 841.89];
const marker = "ALVORVS3007";
export const scenarioIds = ["a1", "a0", "memoria", "densa"];
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function document(title) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setTitle(title);
  pdf.setCreationDate(epoch);
  pdf.setModificationDate(epoch);
  return { pdf, font: await pdf.embedFont(StandardFonts.Helvetica) };
}

function write(page, font, text, x, y, size) {
  page.drawText(text, { x, y, size, font, color: ink });
}

async function vector(id, size, columns, rows) {
  const tag = id.toUpperCase();
  const { pdf, font } = await document(`Prancha vetorial ${tag}`);
  const [width, height] = size;
  for (let number = 1; number <= 2; number++) {
    const page = pdf.addPage(size);
    page.drawRectangle({ x: 30, y: 30, width: width - 60, height: height - 60, borderColor: ink, borderWidth: 1 });
    write(page, font, `${tag} FOLHA ${number}`, 55, height - 100, 44);
    write(page, font, "Cortes repetidos com trechos vetoriais e cotas de ensaio", 57, height - 143, 21);
    for (let c = 0; c < columns; c++) {
      for (let r = 0; r < rows; r++) {
        const x = 53 + c * ((width - 110) / columns);
        const y = 65 + r * ((height - 265) / rows);
        const len = 8 + ((c * 29 + r * 37 + number * 11) % 12);
        for (const [dx, dy, ex, ey] of [[0, 0, len, 0], [len, 0, len, 11], [2, 2, len - 1, 9]]) {
          page.drawLine({ start: { x: x + dx, y: y + dy }, end: { x: x + ex, y: y + ey }, thickness: .65, color: line });
        }
      }
    }
    if (number === 2) write(page, font, marker, 56, height - 180, 23);
  }
  return { size, tag, pages: 2, segmentsPerPage: 3 * columns * rows, linesPerPage: null,
    original: Buffer.from(await pdf.save()) };
}

async function memory() {
  const { pdf, font } = await document("Memória de cálculo sintética");
  const pages = 180;
  const linesPerPage = 46;
  for (let number = 1; number <= pages; number++) {
    const page = pdf.addPage(A4);
    write(page, font, `MEMORIA FOLHA ${number}`, 45, 776, 20);
    write(page, font, "Elemento | esforço solicitante | coeficiente | combinação | observação", 45, 745, 10);
    for (let row = 1; row <= linesPerPage; row++) {
      const load = ((number * 101 + row * 17) % 973) + 14;
      const span = (((number + row * 2) % 83) / 10 + 1).toFixed(2);
      const coefficient = (1 + ((row + number) % 50) / 100).toFixed(2).replace(".", ",");
      write(page, font, `Elemento E${number}-${row}   |   ${load} kN   |   ${coefficient}   |   L = ${span} m   |   Conferir combinação ${row % 7 + 1}.`,
        45, 715 - (row - 1) * 13.5, 9.4);
    }
    if (number === pages) write(page, font, marker, 45, 67, 12);
  }
  return { size: A4, tag: "MEMORIA", pages, segmentsPerPage: null, linesPerPage,
    original: Buffer.from(await pdf.save()) };
}

async function compared(input) {
  const pdf = await PDFDocument.load(input, { updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  write(pdf.getPage(0), font, "R01 - documento comparado", 55, 32, 14);
  pdf.setSubject("R01 - comparação de desempenho");
  return Buffer.from(await pdf.save());
}

function denseReview(name) {
  const findings = [], marks = [];
  const push = (page, findingId, kind, points) => marks.push({ id: marks.length + 1, page, findingId, kind, points });
  for (let index = 0; index < 200; index++) {
    const id = index + 1;
    const page = 1 + Math.floor(index / 10);
    const x = .14 + (index % 5) * .15;
    const y = index % 10 < 5 ? .29 : .65;
    findings.push({ id, page, status: ["Aberto", "Respondido", "Verificado"][index % 3], author: "Revisora sintética",
      comment: `Conferir a combinação no apontamento ${id}.`, reply: "" });
    push(page, id, "Seta", [[x - .031, y - .018], [x, y]]);
    push(page, id, "Nuvem", [[x - .018, y - .022], [x + .041, y + .031]]);
    push(page, id, "Retângulo", [[x, y], [x + .033, y + .024]]);
  }
  for (let page = 1; page <= 20; page++) {
    push(page, null, "Nota", [[.16, .83]]);
    push(page, null, "Nota", [[.36, .86]]);
  }
  return { name, lastFindingId: findings.length, lastMarkId: marks.length, findings, marks };
}

function packFixture(pdf, review) {
  const json = Buffer.from(JSON.stringify(review));
  const header = Buffer.alloc(12);
  header.write("REVISA02");
  header.writeUInt32BE(json.length, 8);
  return Buffer.concat([header, json, pdf]);
}

export async function makeFixtures(ids) {
  let memo;
  const cases = [];
  for (const id of ids) {
    let source;
    if (id === "a1") source = await vector(id, [2383.94, 1683.78], 78, 58);
    else if (id === "a0") source = await vector(id, [3370.39, 2383.94], 112, 86);
    else {
      if (!memo) {
        memo = await memory();
        memo.revised = await compared(memo.original);
      }
      source = memo;
    }
    const { size, tag, pages, segmentsPerPage, linesPerPage, original } = source;
    const name = `${tag.toLowerCase()}-r00.pdf`;
    const initial = id === "densa" ? denseReview(name) : { findings: [], marks: [] };
    const input = id === "densa" ? packFixture(original, initial) : original;
    const revised = source.revised ?? await compared(original);
    cases.push({
      id, pages, title: (page) => `${tag} FOLHA ${page}`, marker, original, initial,
      input: { name: id === "densa" ? "memoria-r00.revisa" : name, mimeType: id === "densa" ? "application/octet-stream" : "application/pdf", buffer: input },
      revised: { name: `${tag.toLowerCase()}-r01.pdf`, mimeType: "application/pdf", buffer: revised },
      fixture: {
        dimensionsPt: size, pages, segmentsPerPage, linesPerPage,
        findings: initial.findings.length, marks: initial.marks.length,
        originalBytes: original.length, inputBytes: input.length, comparedBytes: revised.length,
        sourceSha256: sha256(original), inputSha256: sha256(input), comparedSha256: sha256(revised),
      },
    });
  }
  return cases;
}
