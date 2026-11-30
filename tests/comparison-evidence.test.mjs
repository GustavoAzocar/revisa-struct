import assert from "node:assert/strict";
import test from "node:test";
import { validComparisonEvidence, identifyComparedPdf } from "../src/comparison-evidence.js";
import { changeFindingStatus, findingConversation } from "../src/finding-conversation.js";
import { pack, unpack } from "../src/review.js";

const pdf = new TextEncoder().encode("%PDF-1.7");
const finding = { id: 7, page: 1, author: "Ana", comment: "Apoio", reply: "Respondido na origem", status: "Respondido" };
const evidence = {
  name: "R01.pdf",
  sha256: "a".repeat(64),
  page: 2,
  region: [.2, .3, .5, .6],
};
const document = (item) => ({
  name: "R00.pdf",
  lastFindingId: 7,
  lastMarkId: 1,
  findings: [item],
  marks: [{ id: 1, page: 1, findingId: 7, kind: "Retângulo", points: [[.18, .31], [.5, .6]] }],
});

test("identifica os bytes da revisão comparada pelo SHA-256", async () => {
  const hash = await identifyComparedPdf(new TextEncoder().encode("abc"));
  assert.equal(hash, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.notEqual(hash, await identifyComparedPdf(new TextEncoder().encode("abd")));
});

test("grava as duas decisões em REVISA06 e preserva a geometria e o PDF da origem", async () => {
  const review = document({ ...finding });
  const item = review.findings[0];
  const now = new Date("2026-11-30T15:00:00.000Z");
  changeFindingStatus(item, "Verificado", "Ana", { now, reason: " Conferido. ", evidence });
  changeFindingStatus(item, "Aberto", "Rui", { now, reason: "Ver detalhe de aço.", evidence: { ...evidence, region: null } });
  const bytes = new Uint8Array(await pack(pdf, review).arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.subarray(0, 8)), "REVISA06");
  const restored = unpack(bytes);
  assert.deepEqual(restored.pdf, pdf);
  assert.deepEqual(restored.review.marks, review.marks);
  const entries = findingConversation(restored.review.findings[0]);
  assert.deepEqual(entries.map(({ value }) => value), ["Respondido na origem", "Verificado", "Aberto"]);
  assert.deepEqual(entries[1].evidence, evidence);
  assert.equal(entries[1].reason, "Conferido.");
  assert.equal(entries[2].evidence.region, null);
});

test("valida dimensões, identidade e justificativa antes de registrar a decisão", () => {
  const item = { ...finding };
  assert.ok(validComparisonEvidence(evidence));
  assert.ok(!validComparisonEvidence({ ...evidence, page: 0 }));
  assert.ok(!validComparisonEvidence({ ...evidence, sha256: "R01.pdf" }));
  assert.ok(!validComparisonEvidence({ ...evidence, region: [0, .5, .5, .2] }));
  assert.throws(() => changeFindingStatus(item, "Verificado", "Ana", { evidence }), /evidência/i);
  assert.equal(item.status, "Respondido");
  const invalidReview = document({
    ...item, events: [{
      field: "status", previous: "Aberto", value: "Verificado", at: "2026-11-30T15:00:00.000Z",
      reason: "Conferido.", author: "Ana", evidence: { ...evidence, sha256: "incorreto" },
    }],
  });
  assert.throws(() => pack(pdf, invalidReview), /inválidos/i);
});
