import assert from "node:assert/strict";
import test from "node:test";
import { createReview, pack, unpack } from "../src/review.js";

const pdf = new Uint8Array([37, 80, 68, 70, 0, 255, 10]);
const name = "Memória.pdf";
const finding = {
  id: 7,
  page: 2,
  author: "Lúcia",
  comment: "Conferir Ø e γ",
  reply: "Já conferido ✓",
  status: "Respondido",
};
const geometry = {
  page: 2,
  kind: "Seta",
  points: [
    [0, 1],
    [1, 0],
  ],
};
const mark = { ...geometry, id: 11, findingId: finding.id };
const grouped = {
  name,
  lastFindingId: 8,
  lastMarkId: 16,
  findings: [finding],
  marks: [
    mark,
    { id: 12, findingId: 7, page: 3, kind: "Nota", points: [[0.25, 0.5]] },
    { ...geometry, id: 15, findingId: null, kind: "Destaque" },
  ],
};

// Independent fixture writer for legacy files and files pack() would reject.
function fixture(version, metadata) {
  const json = Buffer.from(JSON.stringify(metadata));
  const header = Buffer.alloc(12);
  header.write(version, 0, "ascii");
  header.writeUInt32BE(json.length, 8);
  return Uint8Array.from(Buffer.concat([header, json, pdf]));
}

const encode = async (review, sourcePdf = pdf) =>
  new Uint8Array(await pack(sourcePdf, review).arrayBuffer());

test("migra REVISA01 mantendo ordem, IDs, páginas, Unicode e os bytes de entrada", async () => {
  const second = { ...finding, id: 2, page: 1, status: "Verificado" };
  const note = { kind: "Nota", points: [[0.5, 0.5]] };
  const legacy = fixture("REVISA01", {
    name,
    items: [
      { ...finding, ...geometry },
      { ...second, ...note },
    ],
  });
  const original = legacy.slice();
  const migrated = unpack(legacy);
  assert.deepEqual(migrated, {
    pdf,
    review: {
      name,
      lastFindingId: 7,
      lastMarkId: 7,
      findings: [finding, second],
      marks: [
        { ...geometry, id: 7, findingId: 7 },
        { ...note, id: 2, page: 1, findingId: 2 },
      ],
    },
  });
  assert.deepEqual(legacy, original);
  const saved = await encode(migrated.review, migrated.pdf);
  assert.equal(Buffer.from(saved.subarray(0, 8)).toString(), "REVISA02");
  assert.deepEqual(unpack(saved), migrated);
});

test("grava e reabre duas marcas vinculadas e uma livre com o PDF original", async () => {
  const bytes = await encode(grouped);
  const container = new Uint8Array(bytes.length + 10);
  container.set(bytes, 5);
  assert.deepEqual(unpack(container.subarray(5, -5)), {
    review: grouped,
    pdf,
  });
});

test("preserva os últimos IDs após excluir marcas ou apontamentos", async () => {
  const review = {
    ...createReview(name),
    lastFindingId: 8,
    lastMarkId: 16,
  };
  assert.deepEqual(unpack(await encode(review)), { review, pdf });
});

test("aceita o maior ID válido de um arquivo legado", () => {
  const id = Number.MAX_SAFE_INTEGER;
  const { review } = unpack(
    fixture("REVISA01", {
      name,
      items: [{ ...finding, ...geometry, id }],
    }),
  );
  assert.equal(review.lastFindingId, id);
  assert.equal(review.lastMarkId, id);
  assert.equal(review.marks[0].findingId, id);
});

test("rejeita vínculos inexistentes tanto ao ler quanto ao gravar", () => {
  const review = { ...grouped, marks: [{ ...mark, findingId: 8 }] };
  assert.throws(
    () => unpack(fixture("REVISA02", review)),
    /apontamento inexistente/,
  );
  assert.throws(() => pack(pdf, review), /apontamento inexistente/);
});

test("rejeita IDs duplicados, contadores inconsistentes e coordenadas fora da página", () => {
  const cases = [
    [
      { ...grouped, findings: [finding, finding] },
      /apontamento inválido ou repetido/,
    ],
    [{ ...grouped, marks: [mark, mark] }, /marca inválido ou repetido/],
    [{ ...grouped, lastMarkId: 1 }, /marca inválido ou repetido/],
    [{ ...grouped, lastFindingId: -1 }, /Numeração da revisão inválida/],
    [
      { ...grouped, marks: [{ ...mark, points: [[2, 0]] }] },
      /coordenadas inválidas/,
    ],
  ];
  for (const [metadata, error] of cases)
    assert.throws(() => unpack(fixture("REVISA02", metadata)), error);
  assert.throws(
    () => unpack(fixture("REVISA01", { name, items: [null] })),
    /apontamento inválido/,
  );
});

test("distingue arquivo truncado, versão desconhecida e metadados inválidos", () => {
  const bytes = fixture("REVISA02", grouped);
  assert.throws(() => unpack(bytes.subarray(0, 12)), /Revisão incompleta/);
  assert.throws(
    () => unpack(fixture("REVISA04", grouped)),
    /versão.*desconhecida/i,
  );
  bytes[12] = 255;
  assert.throws(() => unpack(bytes), /Metadados da revisão inválidos/);
});
