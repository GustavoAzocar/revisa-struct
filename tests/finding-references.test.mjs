import assert from "node:assert/strict";
import test from "node:test";
import { appendMarks, createReview, pack, unpack } from "../src/review.js";
import { describeReference, makeReferenceRegion, referenceLocation, validReference } from "../src/finding-references.js";
import { filterFindings, findingLocation, primaryFindingLocation } from "../src/finding-list.js";
import { linkMark } from "../src/mark-groups.js";
import { createReviewHistory, snapshotReview } from "../src/review-history.js";

const pdf = Uint8Array.of(37, 80, 68, 70, 10);
const table = { page: 12, region: [0.5, 0.25, 0.75, 0.5], description: "Tabela de concreto C35" };
const note = { page: 7, description: "Nota de cálculo" };
const reviewWithMainMark = () => {
  const review = createReview("Memorial.pdf");
  appendMarks(review, 3, [{ kind: "Seta", points: [[0.25, 0.25], [0.5, 0.5]] }], "new", {
    comment: "Conferir a classe C30",
  });
  return review;
};

test("valida a página física e as frações da região, inclusive com arraste invertido", () => {
  assert.deepEqual(makeReferenceRegion([0.75, 0.25], [0.5, 0.5]), table.region);
  assert.equal(validReference(table, 12), true);
  assert.equal(validReference(note, 12), true);
  assert.equal(validReference(table, 11), false);
  assert.equal(validReference(null), false);
  for (const page of [0, -1, 2.5, "3", NaN, Infinity])
    assert.equal(validReference({ ...table, page }), false);
  for (const region of [null, [], [0.5, 0.5, 0.5, 1], [0, 0, 2, 1], ["0", 0, 1, 1]])
    assert.equal(validReference({ ...table, region }), false);
  assert.equal(validReference({ ...table, description: false }), false);
});

test("grava as referências sem mudar IDs, marcas, destaques e bytes do PDF", async () => {
  const review = reviewWithMainMark();
  const finding = review.findings[0];
  finding.references = [table, note];
  appendMarks(review, 3, [{
    kind: "Destaque", points: [[0.1, 0.1], [0.2, 0.15]],
    textAnchor: { quote: "Concreto", rects: [[0.1, 0.1, 0.2, 0.15]] },
  }], finding.id);
  const encode = async () => new Uint8Array(await pack(pdf, review).arrayBuffer());
  const header = (bytes) => new TextDecoder().decode(bytes.slice(0, 8));
  const stored = await encode();
  assert.equal(header(stored), "REVISA04");
  assert.deepEqual(unpack(stored), { pdf, review });
  delete finding.references;
  assert.equal(header(await encode()), "REVISA03");
  review.marks.pop();
  assert.equal(header(await encode()), "REVISA02");
  finding.references = [{ ...note, page: 0 }];
  assert.throws(() => pack(pdf, review), /Referência interna inválida/);
});

test("a busca encontra o único apontamento pela referência e localiza o detalhe", () => {
  const review = reviewWithMainMark();
  const finding = review.findings[0];
  finding.references = [table, note];
  assert.deepEqual(filterFindings(review.findings, review.marks, { page: 12, query: "TABELA C35" }), [finding]);
  assert.deepEqual(filterFindings(review.findings, review.marks, { page: 7, query: "calculo" }), [finding]);
  assert.deepEqual(filterFindings(review.findings, review.marks, { page: 11 }), []);
  assert.deepEqual(findingLocation(finding, review.marks, 12), {
    page: 12, point: [0.625, 0.375], reference: table,
  });
  assert.deepEqual(findingLocation(finding, review.marks, 7), {
    page: 7, point: null, reference: note,
  });
  assert.deepEqual(primaryFindingLocation(finding, review.marks[0]), {
    page: 3, point: [0.375, 0.375],
  });
  assert.deepEqual(primaryFindingLocation(finding), { page: 3, point: null });
  assert.deepEqual(referenceLocation(note), { page: 7, point: null });
  assert.match(describeReference(table), /^Página 12 .* Tabela de concreto C35$/);
});

test("desfazer a remoção restaura a referência sem mexer nas marcas", () => {
  const review = reviewWithMainMark();
  review.findings[0].references = [table, note];
  const history = createReviewHistory();
  const initial = snapshotReview(review);
  history.record(initial);
  review.findings[0].references = [note];
  assert.equal(history.undo(review), true);
  assert.deepEqual(review.findings[0].references, [table, note]);
  assert.equal(history.redo(review), true);
  assert.deepEqual(review.findings[0].references, [note]);
  assert.deepEqual(review.marks, initial.marks);
});

test("reunir grupos conserva as referências dos dois apontamentos", () => {
  const review = reviewWithMainMark();
  review.findings[0].references = [table];
  const sourceFinding = appendMarks(review, 7, [{
    kind: "Nota", points: [[0.5, 0.5]],
  }], "new", {});
  sourceFinding.references = [note];
  const plan = linkMark(review, 2, 1);
  assert.equal(plan.state.findings.length, 1);
  assert.deepEqual(plan.state.findings[0].references, [table, note]);
  assert.deepEqual(plan.state.marks.map(({ findingId }) => findingId), [1, 1]);
});
