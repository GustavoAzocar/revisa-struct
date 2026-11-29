import assert from "node:assert/strict";
import test from "node:test";
import { textAnchorGeometry, validTextAnchor } from "../src/text-anchor.js";
import { createReview, appendMarks, pack, unpack } from "../src/review.js";

const page = { left: 100, top: 50, width: 400, height: 800 };
const fragments = [
  { left: 124, top: 130, right: 270, bottom: 150 },
  { left: 120, top: 160, right: 190, bottom: 180 },
  { left: 110, top: 180, right: 110, bottom: 180 },
  { left: 20, top: 80, right: 70, bottom: 110 },
];
const quote = "Revisão do coeficiente\nØ16";

test("normaliza cada linha sem preencher o espaço entre elas", () => {
  const result = textAnchorGeometry(quote, fragments, page);
  assert.deepEqual(result, {
    points: [[0.05, 0.1], [0.425, 0.1625]],
    textAnchor: { quote, rects: [
      [0.06, 0.1, 0.425, 0.125],
      [0.05, 0.1375, 0.225, 0.1625],
    ] },
  });
  const doubled = fragments.map((box) => Object.fromEntries(
    Object.entries(box).map(([key, value]) => [key, value * 2]),
  ));
  assert.deepEqual(textAnchorGeometry(quote, doubled, {
    left: 200, top: 100, width: 800, height: 1600,
  }), result);
  assert.equal(textAnchorGeometry(" ", fragments, page), null);
});

test("recorta na página e rejeita âncoras com áreas vazias ou fora dos limites", () => {
  const result = textAnchorGeometry("a", [
    { left: 80, top: 40, right: 180, bottom: 90 },
    { left: 80, top: 250, right: 80, bottom: 280 },
  ], page);
  assert.deepEqual(result.textAnchor.rects, [[0, 0, 0.2, 0.05]]);
  assert.ok(validTextAnchor(result.textAnchor));
  assert.equal(validTextAnchor({ quote, rects: [[0, 0, -0.2, 0.4]] }), false);
  assert.equal(validTextAnchor({ quote, rects: [[0.2, 0.1, 0.2, 0.4]] }), false);
});

test("preserva citação e retângulos no arquivo e guarda a versão anterior sem âncoras", async () => {
  const pdf = Uint8Array.of(37, 80, 68, 70);
  const review = createReview("memória.pdf");
  const region = { kind: "Destaque", points: [[0.1, 0.1], [0.2, 0.2]] };
  appendMarks(review, 1, [region], "new");
  assert.equal(await pack(pdf, review).slice(0, 8).text(), "REVISA02");
  appendMarks(review, 2, [{ kind: "Destaque", ...textAnchorGeometry(quote, fragments, page) }], "new");
  const saved = pack(pdf, review);
  assert.equal(await saved.slice(0, 8).text(), "REVISA03");
  assert.deepEqual(unpack(new Uint8Array(await saved.arrayBuffer())), { pdf, review });
  const anchor = review.marks[1].textAnchor;
  review.marks[1].kind = "Nota";
  assert.throws(() => pack(pdf, review), /Destaque de texto inválido/);
  review.marks[1].kind = "Destaque";
  anchor.rects[0][2] = 1.1;
  assert.throws(() => pack(pdf, review), /Destaque de texto inválido/);
});
