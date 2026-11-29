import assert from "node:assert/strict";
import test from "node:test";
import {
  createModel,
  createPreset,
  kitText,
  mergeKit,
  placeModel,
  readKit,
} from "../src/library.js";
import {
  appendMarks,
  createReview,
  defaultStyle,
  pack,
  unpack,
} from "../src/review.js";

const blue = { color: "#245fa0", width: 3.5, opacity: 0.85 };
const exampleMarks = [
  {
    kind: "Nuvem",
    points: [
      [0.25, 0.2],
      [0.4, 0.3],
    ],
    id: 8,
    page: 10,
    findingId: 4,
  },
  {
    kind: "Chamada",
    points: [
      [0.4, 0.26],
      [0.45, 0.22],
      [0.55, 0.28],
    ],
    style: blue,
    text: "Conferir Ø e γ",
    author: "Autor do documento original",
    reply: "Uma resposta privada",
    date: "2026-11-29",
    evidence: "Foto do documento original",
    id: 11,
    page: 10,
    findingId: 4,
  },
];
const a1 = { width: 2384, height: 1684 };
const a4 = { width: 595, height: 842 };
const model = createModel(
  "Compatibilização",
  exampleMarks,
  a1,
  "Conferir a ancoragem",
  true,
);
const preset = createPreset("Seta azul", { kind: "Seta", style: blue });
const emphasis = createPreset("Destaque translúcido", { kind: "Destaque" });

test("kits preservam ordem e somente os campos reutilizáveis confirmados", () => {
  const text = kitText([preset, emphasis, model]);
  assert.deepEqual(readKit(text), [preset, emphasis, model]);
  assert.match(text, /Conferir Ø e γ/);
  assert.deepEqual(emphasis.style, defaultStyle("Destaque"));
  for (const key of [
    "author",
    "date",
    "reply",
    "evidence",
    "page",
    "findingId",
    "points",
  ])
    assert.ok(!text.includes('"' + key + '"'), key);

  const geometryOnly = createModel("Ancoragem", exampleMarks, a1, "", false);
  assert.equal(geometryOnly.comment, "");
  assert.equal(geometryOnly.marks[1].text, "");
  assert.deepEqual(geometryOnly.marks[1].style, blue);
});

test("nomes em conflito podem ser mantidos, substituídos ou copiados", () => {
  const local = [preset, model];
  const incoming = [createPreset(" SETA AZUL ", { kind: "Seta" }), emphasis];
  const original = kitText(local);
  assert.deepEqual(mergeKit(local, incoming, "keep"), [...local, emphasis]);
  assert.deepEqual(mergeKit(local, incoming, "replace"), [
    incoming[0],
    model,
    emphasis,
  ]);
  const renamed = mergeKit(
    local,
    [...incoming, { ...preset, name: "Seta azul (2)" }],
    "copy",
  );
  assert.deepEqual(
    renamed.map((item) => item.name),
    [
      "Seta azul",
      "Compatibilização",
      "SETA AZUL (3)",
      "Destaque translúcido",
      "Seta azul (2)",
    ],
  );
  assert.equal(kitText(local), original);
});

test("rejeita versão, geometria, aparência e nomes duplicados inválidos", () => {
  const kit = JSON.parse(kitText([model]));
  assert.throws(
    () => readKit(JSON.stringify({ ...kit, version: 99 })),
    /versão/,
  );
  assert.throws(
    () => kitText([model, { ...model, name: "COMPATIBILIZAÇÃO" }]),
    /Já existe/,
  );
  assert.throws(
    () => kitText([{ ...preset, style: { ...blue, opacity: 1.3 } }]),
    /aparência/,
  );
  const malformed = structuredClone(kit);
  malformed.items[0].marks[1].offsets[2] =
    malformed.items[0].marks[1].offsets[1];
  assert.throws(() => readKit(JSON.stringify(malformed)), /caixa/);
});

test("reposiciona o grupo em A1 e em A4 sem deformar a composição", () => {
  const anchor = [0.45, 0.35];
  for (const size of [a1, a4]) {
    const [cloud, callout] = placeModel(model, anchor, size);
    assert.deepEqual(cloud.points[0], anchor);
    const unit = Math.min(size.width, size.height);
    const dx = ((cloud.points[1][0] - anchor[0]) * size.width) / unit;
    const dy = ((cloud.points[1][1] - anchor[1]) * size.height) / unit;
    assert.ok(Math.abs(dx - model.marks[0].offsets[1][0]) < 1e-12);
    assert.ok(Math.abs(dy - model.marks[0].offsets[1][1]) < 1e-12);
    assert.equal(callout.text, "Conferir Ø e γ");
  }
  assert.equal(placeModel(model, [0.99, 0.99], a4), null);
  const [thin] = readKit(
    kitText([
      {
        ...model,
        marks: [
          {
            ...model.marks[1],
            offsets: [
              [0, 0],
              [Number.MIN_VALUE, 0.1],
              [2 * Number.MIN_VALUE, 0.2],
            ],
          },
        ],
      },
    ]),
  );
  assert.equal(placeModel(thin, anchor, a4), null);
});

test("novas ocorrências preservam estilos e vínculos ao salvar e reabrir", async () => {
  const review = createReview("Prancha.pdf");
  const pdf = new Uint8Array([37, 80, 68, 70, 0, 255, 10]);
  const first = appendMarks(
    review,
    1,
    placeModel(model, [0.15, 0.3], a1),
    "new",
    { comment: model.comment },
  );
  const second = appendMarks(
    review,
    2,
    placeModel(model, [0.45, 0.3], a4),
    "new",
    { comment: model.comment },
  );
  const arrow = {
    kind: "Seta",
    style: blue,
    points: [
      [0.1, 0.1],
      [0.2, 0.2],
    ],
  };
  appendMarks(review, 2, [arrow], first.id);
  appendMarks(review, 2, [arrow], null);
  assert.equal(first.author, "");
  assert.equal(second.reply, "");
  assert.equal(second.status, "Aberto");
  assert.deepEqual(
    review.marks.map((mark) => mark.findingId),
    [1, 1, 2, 2, 1, null],
  );
  assert.deepEqual(
    review.marks.map((mark) => mark.id),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(review.marks[3].text, "Conferir Ø e γ");
  assert.notEqual(review.marks[3].style, model.marks[1].style);
  const blob = await pack(pdf, review).arrayBuffer();
  assert.deepEqual(unpack(new Uint8Array(blob)), { review, pdf });
});

test("limite de numeração e vínculo ausente preservam o estado", () => {
  const review = createReview("Prancha.pdf");
  const mark = { kind: "Nota", points: [[0.1, 0.2]] };
  assert.throws(
    () => appendMarks(review, 1, [mark], 9),
    /Selecione um apontamento/,
  );
  assert.deepEqual(review, createReview("Prancha.pdf"));
  review.lastMarkId = Number.MAX_SAFE_INTEGER;
  assert.throws(
    () => appendMarks(review, 1, [mark], "new"),
    /limite de numeração/,
  );
  assert.equal(review.lastFindingId, 0);
  assert.equal(review.marks.length, 0);
});
