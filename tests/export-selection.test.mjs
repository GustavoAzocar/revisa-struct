import assert from "node:assert/strict";
import test from "node:test";
import { exportSelection, parseExportPages } from "../src/export-selection.js";

const review = {
  name: "Estrutura.pdf",
  findings: [
    { id: 1, page: 1, status: "Aberto", comment: "primeiro" },
    { id: 4, page: 2, status: "Respondido", comment: "segundo" },
    { id: 7, page: 3, status: "Aberto", comment: "terceiro", references: [{ page: 2 }, { page: 3 }] },
  ],
  marks: [
    { id: 11, findingId: 1, page: 1 },
    { id: 12, findingId: 4, page: 2 },
    { id: 13, findingId: 7, page: 2 },
    { id: 14, findingId: 7, page: 3 },
    { id: 15, findingId: null, page: 2 },
    { id: 16, findingId: null, page: 3 },
  ],
};

test("recorta pelo número físico e preserva IDs e dados da revisão de origem", () => {
  const snapshot = structuredClone(review);
  const selected = exportSelection(review, 4, {
    mode: "filtered", status: "Aberto", pages: new Set([2]),
    findings: new Set([7, 4]), includeFree: true,
  });
  assert.deepEqual(selected.pages, [2]);
  assert.deepEqual(selected.review.findings.map(({ id }) => id), [7]);
  assert.deepEqual(selected.review.findings[0].references, [{ page: 2 }]);
  assert.deepEqual(selected.review.marks.map(({ id }) => id), [13, 15]);
  assert.deepEqual(review, snapshot);
});

test("mantém páginas originais na saída integral e representa seleção filtrada vazia", () => {
  assert.deepEqual(exportSelection(review, 4, { mode: "all", includeFree: false }).pages, [1, 2, 3, 4]);
  const empty = exportSelection(review, 4, {
    mode: "filtered", findings: new Set([99]), includeFree: false,
  });
  assert.deepEqual(empty.pages, []);
  assert.deepEqual(empty.review.findings, []);
  assert.deepEqual(empty.review.marks, []);
});

test("aceita listas e intervalos de páginas e recusa números fora do documento", () => {
  assert.deepEqual(parseExportPages("1, 3-5, 4", 6), new Set([1, 3, 4, 5]));
  assert.equal(parseExportPages(" ", 6), null);
  assert.throws(() => parseExportPages("0, 8", 6), /páginas/i);
  assert.throws(() => parseExportPages("5-3", 6), /páginas/i);
});
