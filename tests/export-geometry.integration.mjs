import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import * as PDFLib from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { annotated } from "../src/export.js";
import { appendMarks, createReview, unpack } from "../src/review.js";
import { adjustedPoints } from "../src/mark-edit.js";

const { PDFDocument, PDFName, PDFNumber, StandardFonts, degrees, rgb } = PDFLib;
const dpi = 72;
// Includes the painted stroke's round cap and raster pixel rounding.
const toleranceAt72Dpi = 4;
const landmarks = [
  { name: "superior esquerdo", x: 0.11, y: 0.09 },
  { name: "superior direito", x: 0.82, y: 0.16 },
  { name: "centro", x: 0.52, y: 0.49 },
  { name: "inferior esquerdo", x: 0.14, y: 0.84 },
  { name: "inferior direito", x: 0.89, y: 0.91 },
];
const pageSizes = [
  { name: "A1", width: 1683.78, height: 2383.94 },
  { name: "A4", width: 595.28, height: 841.89 },
];
const pages = pageSizes.flatMap((size) =>
  [0, 90, 180, 270].map((rotation) => ({ ...size, rotation, userUnit: 1 })),
);
pages.push({
  name: "A4",
  width: pageSizes[1].width / 2,
  height: pageSizes[1].height / 2,
  rotation: 90,
  userUnit: 2,
});

// Place the original targets in PDF space without using the export viewport.
const pdfFractions = {
  0: (x, y) => [x, 1 - y],
  90: (x, y) => [y, x],
  180: (x, y) => [1 - x, y],
  270: (x, y) => [1 - y, 1 - x],
};

async function fixture() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const items = [];
  for (const [index, { width, height, rotation, userUnit }] of pages.entries()) {
    const number = index + 1;
    const page = pdf.addPage([width, height]);
    const left = 37;
    const bottom = 53;
    page.setMediaBox(-30, -25, width + 160, height + 140);
    page.setCropBox(left, bottom, width, height);
    page.setRotation(degrees(rotation));
    if (userUnit !== 1) {
      page.node.set(PDFName.of("UserUnit"), PDFNumber.of(userUnit));
    }
    page.drawText(`REFERENCIA PAGINA ${number}`, {
      x: left + 25,
      y: bottom + height * 0.32,
      size: 12,
      font,
    });
    for (const { x, y } of landmarks) {
      const [u, v] = pdfFractions[rotation](x, y);
      page.drawRectangle({
        x: left + u * width - 4,
        y: bottom + v * height - 4,
        width: 8,
        height: 8,
        color: rgb(0, 0.25, 1),
      });
      items.push({
        id: items.length + 1,
        page: number,
        kind: "Seta",
        status: "Aberto",
        author: "",
        comment: "",
        reply: "",
        points: [[x - 0.09, y], [x, y]],
      });
    }
  }
  const original = Buffer.from(await pdf.save());

  // Open a synthetic 0.1.0 review through the same reader used by the app.
  const metadata = Buffer.from(JSON.stringify({ name: "referencia.pdf", items }));
  const header = Buffer.alloc(12);
  header.write("REVISA01");
  header.writeUInt32BE(metadata.length, 8);
  return { original, ...unpack(Buffer.concat([header, metadata, original])) };
}

function poppler(command, args) {
  try {
    return execFileSync(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 24 * 1024 * 1024,
      timeout: 30_000,
    });
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Instale o Poppler e adicione ${command} ao PATH.`, {
        cause: error,
      });
    }
    throw error;
  }
}

function raster(path, page, resolution) {
  const ppm = poppler("pdftoppm", [
    "-f", String(page), "-l", String(page), "-singlefile", "-r", String(resolution),
    "-cropbox", path,
  ]);
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\r?\n/.exec(
    ppm.toString("ascii", 0, 64),
  );
  assert.ok(header, "Poppler deve gerar um raster PPM RGB");
  const width = Number(header[1]);
  const height = Number(header[2]);
  const pixels = ppm.subarray(header[0].length);
  assert.equal(pixels.length, width * height * 3, "Raster PPM completo");
  return { width, height, pixels };
}

function measure({ width, height, pixels }, relativeY, color, tip = 0) {
  // Each target has its own horizontal band, even on a rotated sheet.
  const firstRow = Math.floor((relativeY - 0.03) * height);
  const lastRow = Math.ceil((relativeY + 0.03) * height);
  let extreme = -Infinity;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let y = firstRow; y < lastRow; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      if (!color(pixels[offset], pixels[offset + 1], pixels[offset + 2])) continue;
      const projectedX = x * tip;
      if (tip && projectedX < extreme) continue;
      if (tip && projectedX > extreme) {
        extreme = projectedX;
        sumX = sumY = count = 0;
      }
      sumX += x + 0.5;
      sumY += y + 0.5;
      count++;
    }
  }
  return count ? [sumX / count, sumY / count] : null;
}

const blue = (r, g, b) => b >= 180 && r < 65 && g < 135;
// Match the arrow stroke without picking up the darker label box when antialiased.
const red = (r, g, b) => r >= 185 && g < 72 && b < 65;
const text = (path) =>
  poppler("pdftotext", ["-f", "1", "-l", String(pages.length), path, "-"])
    .toString("utf8")
    .replace(/\s+/g, " ")
    .trim();

async function loadSource(t, pdf) {
  const fontDirectory = fileURLToPath(
    new URL("standard_fonts", import.meta.resolve("pdfjs-dist/package.json")),
  );
  for (const variant of ["Regular", "Bold"]) {
    const font = join(fontDirectory, `LiberationSans-${variant}.ttf`);
    assert.ok(GlobalFonts.registerFromPath(font, "sans-serif"));
  }
  t.mock.method(globalThis, "fetch", async (url) => {
    const match = /^\/vendor\/pdfjs\/standard_fonts\/(LiberationSans-(?:Regular|Bold)\.ttf)$/.exec(String(url));
    assert.ok(match, "A exportação deve carregar uma fonte local do relatório");
    return new Response(readFileSync(join(fontDirectory, match[1])));
  });
  const task = getDocument({
    data: Uint8Array.from(pdf),
    standardFontDataUrl: fontDirectory + "/",
  });
  t.after(() => task.destroy());
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.window = { PDFLib, requestAnimationFrame: setImmediate };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });
  return task.promise;
}

test("preserva posição das setas, texto e PDF original na exportação", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "revisa-export-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inputPath = join(directory, "referencia.pdf");
  const outputPath = join(directory, "comentado.pdf");

  const { original, pdf, review } = await fixture();
  writeFileSync(inputPath, original);
  const source = await loadSource(t, pdf);

  const output = await annotated(pdf, source, review);
  const outputBytes = new Uint8Array(await output.arrayBuffer());
  writeFileSync(outputPath, outputBytes);
  const exported = await PDFDocument.load(outputBytes);
  const inputText = text(inputPath);
  const expectedText = pages
    .map((_, index) => `REFERENCIA PAGINA ${index + 1}`)
    .join(" ");
  assert.equal(inputText, expectedText, "Texto pesquisável em todas as páginas da origem");
  assert.equal(text(outputPath), inputText, "Texto original continua pesquisável");
  assert.deepEqual(Buffer.from(pdf), original, "Bytes da origem em memória");
  assert.deepEqual(readFileSync(inputPath), original, "Arquivo de origem");

  for (const [index, { name, width, height, rotation, userUnit }] of pages.entries()) {
    const number = index + 1;
    const description = `página ${number}, ${name}, ${rotation}°, UserUnit ${userUnit}`;
    const sourcePage = await source.getPage(number);
    assert.equal(sourcePage.userUnit, userUnit, description);
    await t.test(description, (pageTest) => {
      // Some Poppler versions ignore UserUnit when choosing the raster size.
      // Oversample that fixture and derive the effective scale from its visible width.
      const resolution = dpi * userUnit;
      const before = raster(inputPath, number, resolution);
      const after = raster(outputPath, number, resolution);
      const physicalWidth = (rotation % 180 === 0 ? width : height) * userUnit;
      const pixelsPerPoint = before.width / physicalWidth;
      const tolerance = toleranceAt72Dpi * pixelsPerPoint;
      assert.equal(after.width, before.width);
      assert.equal(after.height, before.height);
      if (userUnit !== 1) {
        const unit = exported.getPage(index).node.lookup(PDFName.of("UserUnit"), PDFNumber);
        assert.equal(unit.asNumber(), userUnit);
      }
      const errors = [];
      for (const { name, x, y } of landmarks) {
        const target = measure(before, y, blue);
        assert.ok(target, `Alvo azul ausente no ${name}`);
        assert.ok(
          Math.hypot(target[0] - x * before.width, target[1] - y * before.height) <= 2,
          `Alvo sintético fora do local esperado no ${name}`,
        );
        const arrow = measure(after, y, red, 1);
        assert.ok(arrow, `Ponta da seta ausente na faixa do ${name}`);
        const distance = Math.hypot(arrow[0] - target[0], arrow[1] - target[1]);
        errors.push({ name, distance });
      }
      const summary = errors
        .map(({ name, distance }) => `${name}: ${distance.toFixed(2)} px`)
        .join(", ");
      const effectiveDpi = (dpi * pixelsPerPoint).toFixed(1);
      pageTest.diagnostic(
        `${effectiveDpi} dpi efetivos, tolerância ${tolerance.toFixed(2)} px. ${summary}`,
      );
      for (const { name, distance } of errors) {
        assert.ok(
          distance <= tolerance,
          `${name}: desvio de ${distance.toFixed(2)} px, limite de ${tolerance.toFixed(2)} px`,
        );
      }
    });
  }
});

test("a chamada agrupada imprime as duas linhas e mantém a ponta com a caixa nos dois lados", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "revisa-callout-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inputPath = join(directory, "prancha.pdf");
  const outputPath = join(directory, "comentado.pdf");
  const original = await PDFDocument.create();
  const width = 595, height = 842;
  const left = 37, bottom = 53, rotation = 90;
  const anchor = [0.5, 0.49];
  const [u, v] = pdfFractions[rotation](...anchor);
  const review = createReview("prancha.pdf");
  const kind = "Chamada";
  const boxToRight = [anchor, [0.64, 0.42], [0.93, 0.56]];
  const boxToLeft = adjustedPoints(boxToRight, [-0.55, 0], null, { kind, width: height, height: width });
  const boxes = [boxToRight, boxToLeft];
  for (const [index, points] of boxes.entries()) {
    const page = original.addPage([width + 130, height + 140]);
    page.setCropBox(left, bottom, width, height);
    page.setRotation(degrees(rotation));
    page.drawRectangle({ x: left, y: bottom, width, height, color: rgb(0.22, 0.24, 0.26) });
    page.drawRectangle({
      x: left + u * width - 3, y: bottom + v * height - 3,
      width: 6, height: 6, color: rgb(0, 0.25, 1),
    });
    appendMarks(review, index + 1, [{ kind, points, text: "Conferir a ancoragem\nAção no aço Ø16" }],
      index === 0 ? "new" : 1, { comment: "Mesmo apontamento nas duas folhas." });
  }
  const pdf = await original.save();
  writeFileSync(inputPath, pdf);
  const source = await loadSource(t, pdf);
  const commented = await annotated(pdf, source, review);
  writeFileSync(outputPath, new Uint8Array(await commented.arrayBuffer()));
  const resolution = 144;
  for (const [index, points] of boxes.entries()) {
    const before = raster(inputPath, index + 1, resolution);
    const after = raster(outputPath, index + 1, resolution);
    const target = measure(before, anchor[1], blue);
    const tip = measure(after, anchor[1], red, index === 0 ? -1 : 1);
    assert.ok(target && tip, "a ponta e seu alvo devem aparecer");
    const distance = Math.hypot(tip[0] - target[0], tip[1] - target[1]);
    t.diagnostic(`Ponta da chamada na página ${index + 1}, ${resolution} dpi, desvio ${distance.toFixed(2)} px`);
    assert.ok(distance <= 4, "a ponta deve coincidir com o detalhe impresso");
    const [, [lx, ty], [rx, by]] = points;
    const pixel = (image, x, y) => {
      const offset = (Math.floor(y) * image.width + Math.floor(x)) * 3;
      return image.pixels.subarray(offset, offset + 3);
    };
    const background = [(lx + rx) / 2 * after.width, (by - 0.018) * after.height];
    assert.ok(pixel(before, ...background).every((c) => c < 80));
    assert.ok(pixel(after, ...background).every((c) => c >= 240), "fundo claro e opaco na prancha escura");
    const unit = Math.min(after.width, after.height) / 680;
    for (const line of [0, 1]) {
      const y0 = Math.ceil(ty * after.height + (6 + line * 14.4) * unit);
      let ink = 0;
      for (let y = y0; y < y0 + 14 * unit; y++)
        for (let x = Math.ceil(lx * after.width + 6 * unit); x < (rx - 0.012) * after.width; x++)
          if (pixel(after, x, y).every((c) => c < 110)) ink++;
      assert.ok(ink > 60, `linha ${line + 1} de texto não aparece na caixa`);
    }
  }
  const reportText = poppler("pdftotext", ["-f", "3", outputPath, "-"]).toString("utf8");
  assert.equal(reportText.match(/R-01/g)?.length, 1);
  assert.match(reportText, /Mesmo apontamento nas duas folhas/);
});

test("exporta espessuras distintas e mantém o fundo legível sob um destaque translúcido", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "revisa-style-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inputPath = join(directory, "estilos.pdf");
  const outputPath = join(directory, "comentado.pdf");
  const original = await PDFDocument.create();
  const page = original.addPage([680, 680]);
  const font = await original.embedFont(StandardFonts.Helvetica);
  page.drawText("Equação 1 - verificação", { x: 154, y: 332, size: 22, font });
  const pdf = await original.save();
  writeFileSync(inputPath, pdf);
  const review = createReview("estilos.pdf");
  for (const [y, width] of [[0.20, 2], [0.31, 8]]) {
    appendMarks(review, 1, [{
      kind: "Seta", points: [[0.18, y], [0.80, y]],
      style: { color: "#2070c0", width, opacity: 0.62 },
    }], null);
  }
  appendMarks(review, 1, [{
    kind: "Destaque", points: [[0.17, 0.42], [0.63, 0.56]],
    style: { color: "#ffc000", width: 2.1, opacity: 0.32 },
  }], null);
  const source = await loadSource(t, pdf);
  const output = await annotated(pdf, source, review);
  writeFileSync(outputPath, new Uint8Array(await output.arrayBuffer()));
  const before = raster(inputPath, 1, 144);
  const after = raster(outputPath, 1, 144);
  const rgbAt = (image, x, y) => image.pixels.subarray(3 * (y * image.width + x), 3 * (y * image.width + x) + 3);
  const x = Math.round(after.width * 0.4);
  const widths = [0.20, 0.31].map((relativeY) => {
    const center = Math.round(after.height * relativeY);
    let n = 0;
    for (let y = center - 22; y < center + 22; y++) {
      const [r, g, b] = rgbAt(after, x, y);
      if (b - r > 60 && b > g) n++;
    }
    return n;
  });
  assert.ok(widths[0] >= 3 && widths[0] <= 5, "linha fina a 144 dpi");
  assert.ok(widths[1] >= 14 && widths[1] <= 18, "linha grossa a 144 dpi");
  // Compare the same original glyphs and white background after removing hue.
  const gray = ([r,g,b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  let dark = 0, light = 0, ink = 0, paper = 0;
  for (let y = Math.round(before.height * 0.46); y < before.height * 0.53; y++) {
    for (let x = Math.round(before.width * 0.22); x < before.width * 0.61; x++) {
      const a = gray(rgbAt(before, x, y));
      const b = gray(rgbAt(after, x, y));
      if (a < 30) { ink += b; dark++; }
      else if (a > 250) { paper += b; light++; }
    }
  }
  assert.ok(dark > 120 && light > 120);
  assert.ok(paper / light < 250, "destaque visível também em escala de cinza");
  assert.ok(paper / light - ink / dark > 145, "as letras permanecem legíveis sob o destaque");
  assert.match(poppler("pdftotext", [outputPath, "-"]).toString("utf8"), /Equação 1/);
});
