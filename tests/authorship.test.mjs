import assert from "node:assert/strict";
import test from "node:test";
import {
  creationBy, describeAttribution, formatUtcDate, recordIntervention, validUtcDate,
} from "../src/authorship.js";
import { createReviewerPreference } from "../src/reviewer-profile.js";
import { createReviewHistory, snapshotReview } from "../src/review-history.js";
import { appendMarks, createReview, pack, unpack } from "../src/review.js";

const originalPdf = new TextEncoder().encode("%PDF-original");
const createdAt = "2026-11-29T12:20:00.000Z";
const answeredAt = "2026-11-29T17:00:00.000Z";
const statusAt = "2026-11-29T17:02:00.000Z";
const mark = { kind: "Seta", points: [[0.10, 0.20], [0.30, 0.40]] };
const replyByBruno = { author: "Bruno", at: answeredAt };
const bytesOf = async (review) => new Uint8Array(await pack(originalPdf, review).arrayBuffer());
const headerOf = (archive) => new TextDecoder().decode(archive.subarray(0, 8));

function fixture(header, meta) {
  const payload = new TextEncoder().encode(JSON.stringify(meta));
  const bytes = new Uint8Array(12 + payload.length + originalPdf.length);
  bytes.set(new TextEncoder().encode(header));
  new DataView(bytes.buffer).setUint32(8, payload.length);
  bytes.set(payload, 12);
  bytes.set(originalPdf, 12 + payload.length);
  return bytes;
}

function storage() {
  const items = new Map();
  return () => ({
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  });
}

test("o nome é opcional, editável e persistido apenas na instalação", () => {
  const first = storage();
  const profile = createReviewerPreference(first);
  const another = createReviewerPreference(storage());
  assert.equal(profile.name, "");
  assert.equal(profile.save("  Ana Júlia  "), true);
  assert.equal(profile.name, "Ana Júlia");
  assert.equal(createReviewerPreference(first).name, "Ana Júlia");
  assert.equal(another.name, "");
  profile.save("Bruno");
  assert.equal(createReviewerPreference(first).name, "Bruno");
  profile.save(" ");
  assert.equal(createReviewerPreference(first).name, "");
});

test("perfil sem armazenamento conserva o nome na sessão", () => {
  const inaccessible = () => { throw Error("Armazenamento indisponível"); };
  const profile = createReviewerPreference(inaccessible);
  assert.equal(profile.name, "");
  assert.equal(profile.save("Ana"), false);
  assert.equal(profile.name, "Ana");
  assert.equal(createReviewerPreference(inaccessible).name, "");
});

test("Ana cria, Bruno abre, responde e registra a situação sem assumir a autoria original", async () => {
  const ana = createReviewerPreference(storage());
  ana.save("Ana");
  const review = createReview("Memória.pdf");
  const first = creationBy(ana.name, new Date(createdAt));
  const created = appendMarks(review, 1, [mark], "new", { ...first, comment: "Conferir C30" });
  const initialArchive = await bytesOf(review);
  assert.equal(headerOf(initialArchive), "REVISA05");

  const bruno = createReviewerPreference(storage());
  bruno.save("Bruno");
  const opened = unpack(initialArchive).review;
  const [finding] = opened.findings;
  assert.equal(recordIntervention(finding, "reply", "Confirmado", bruno.name, new Date(answeredAt)), true);
  assert.equal(recordIntervention(finding, "reply", "Confirmado", bruno.name), false);
  recordIntervention(finding, "status", "Respondido", bruno.name, new Date(statusAt));
  const newMark = creationBy(bruno.name, new Date(statusAt));
  appendMarks(opened, 1, [mark], finding.id, newMark);
  appendMarks(opened, 2, [mark], null, newMark);
  bruno.save("Carlos");
  ana.save("");

  const reopened = unpack(await bytesOf(opened));
  assert.deepEqual(reopened.pdf, originalPdf);
  assert.deepEqual(reopened.review.findings, [{
    ...created,
    reply: "Confirmado",
    status: "Respondido",
    replyAttribution: replyByBruno,
    events: [
      { field: "reply", previous: "", value: "Confirmado", ...replyByBruno },
      { field: "status", previous: "Aberto", value: "Respondido", author: "Bruno", at: statusAt },
    ],
  }]);
  assert.deepEqual(reopened.review.marks, [
    { ...mark, id: 1, page: 1, findingId: 1, ...first },
    { ...mark, id: 2, page: 1, findingId: 1, ...newMark },
    { ...mark, id: 3, page: 2, findingId: null, ...newMark },
  ]);
  assert.throws(() => recordIntervention(finding, "author", "Carlos", "Carlos"), /Campo de intervenção inválido/);
});

test("arquivos antigos preservam autoria existente e não inferem data ou autoria da resposta", async () => {
  const original = {
    id: 4, page: 1, author: "Lúcia", comment: "Conferir", reply: "Resposta antiga", status: "Respondido",
  };
  const reviewV2 = createReview("Legado.pdf");
  reviewV2.findings = [original];
  reviewV2.marks = [{ ...mark, page: 1, id: 4, findingId: 4 }];
  reviewV2.lastFindingId = reviewV2.lastMarkId = 4;
  const v1 = { name: reviewV2.name, items: [{ ...original, ...mark }] };
  const v3 = {
    ...reviewV2,
    marks: [{ ...reviewV2.marks[0], kind: "Destaque", textAnchor: { quote: "Trecho", rects: [[.1, .2, .3, .4]] } }],
  };
  const v4 = {
    ...reviewV2, findings: [{ ...original, references: [{ page: 2, description: "Tabela" }] }],
  };
  for (const [header, stored, readAgain] of [
    ["REVISA01", v1, "REVISA02"],
    ["REVISA02", reviewV2, "REVISA02"],
    ["REVISA03", v3, "REVISA03"],
    ["REVISA04", v4, "REVISA04"],
  ]) {
    const { review, pdf } = unpack(fixture(header, stored));
    const [finding] = review.findings;
    assert.deepEqual(pdf, originalPdf);
    assert.equal(finding.author, "Lúcia");
    assert.equal(finding.createdAt, undefined);
    assert.equal(finding.replyAttribution, undefined);
    assert.equal(finding.events, undefined);
    assert.equal(review.marks[0].author, undefined);
    assert.equal(review.marks[0].createdAt, undefined);
    assert.equal(headerOf(await bytesOf(review)), readAgain);
  }
  const { review } = unpack(fixture("REVISA01", v1));
  recordIntervention(review.findings[0], "reply", "Resposta de Bruno", "Bruno", new Date(answeredAt));
  const [updated] = unpack(await bytesOf(review)).review.findings;
  assert.equal(updated.createdAt, undefined);
  assert.equal(updated.author, "Lúcia");
  assert.equal(updated.events[0].previous, "Resposta antiga");
  assert.deepEqual(updated.replyAttribution, replyByBruno);
});

test("desfazer e refazer restaura texto, autoria e data da intervenção juntos", () => {
  const review = createReview("Memória.pdf");
  const history = createReviewHistory();
  const finding = appendMarks(review, 1, [mark], "new", creationBy("Ana", new Date(createdAt)));
  history.record(snapshotReview(review));
  recordIntervention(finding, "reply", "Confirmado", "Bruno", new Date(answeredAt));
  history.record(snapshotReview(review));
  recordIntervention(finding, "reply", "", "Clara", new Date(statusAt));
  assert.equal(finding.replyAttribution, undefined);
  history.undo(review);
  assert.deepEqual(review.findings[0].replyAttribution, replyByBruno);
  history.undo(review);
  assert.equal(review.findings[0].events, undefined);
  history.redo(review);
  assert.equal(review.findings[0].reply, "Confirmado");
  assert.deepEqual(review.findings[0].replyAttribution, replyByBruno);
});

test("datas novas têm UTC explícito, com validação na leitura e na gravação", async () => {
  assert.equal(validUtcDate(answeredAt), true);
  assert.match(formatUtcDate(answeredAt), /29\/11\/2026.*17:00 UTC/);
  assert.equal(describeAttribution("", undefined), "Autor não informado · Data não registrada");
  assert.equal(describeAttribution("Lúcia", undefined), "Lúcia · Data não registrada");
  for (const date of [
    "2026-11-29T17:00:00", "2026-11-29T14:00:00.000-03:00",
    "2026-02-30T12:20:00.000Z", "2026-11-29T24:00:00.000Z",
  ]) assert.equal(validUtcDate(date), false);

  const review = createReview("Memória.pdf");
  appendMarks(review, 1, [mark], "new", creationBy("Ana", new Date(createdAt)));
  for (const mutate of [
    ({ findings }) => { findings[0].createdAt = "ontem"; },
    ({ marks }) => { marks[0].author = null; },
    ({ marks }) => { marks[0].createdAt = "2026-11-29T12:20:00"; },
    ({ findings }) => { findings[0].events = [{ field: "author", previous: "Ana", value: "Bruno", ...replyByBruno }]; },
    ({ findings }) => { findings[0].replyAttribution = replyByBruno; },
  ]) {
    const corrupt = structuredClone(review);
    mutate(corrupt);
    assert.throws(() => pack(originalPdf, corrupt), /Dados de autoria inválidos/);
    assert.throws(() => unpack(fixture("REVISA05", corrupt)), /Dados de autoria inválidos/);
  }
  assert.equal(headerOf(await bytesOf(review)), "REVISA05");
});
