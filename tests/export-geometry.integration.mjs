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
import { unpack } from "../src/review.js";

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

function measure({ width, height, pixels }, relativeY, color, tip = false) {
  // Each target has its own horizontal band, even on a rotated sheet.
  const firstRow = Math.floor((relativeY - 0.03) * height);
  const lastRow = Math.ceil((relativeY + 0.03) * height);
  let right = -1;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let y = firstRow; y < lastRow; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      if (!color(pixels[offset], pixels[offset + 1], pixels[offset + 2])) continue;
      if (tip && x < right) continue;
      if (tip && x > right) {
        right = x;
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

test("preserva posição das setas, texto e PDF original na exportação", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "revisa-export-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inputPath = join(directory, "referencia.pdf");
  const outputPath = join(directory, "comentado.pdf");

  const { original, pdf, review } = await fixture();
  writeFileSync(inputPath, original);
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
  const source = await task.promise;
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.window = { PDFLib, requestAnimationFrame: setImmediate };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });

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
        const arrow = measure(after, y, red, true);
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
