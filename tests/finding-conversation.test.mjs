import test from "node:test";
import assert from "node:assert/strict";
import { appendFindingReply, changeFindingStatus, findingConversation } from "../src/finding-conversation.js";
import { pack, unpack } from "../src/review.js";

const firstAt = "2026-11-30T12:00:00.000Z";
const secondAt = "2026-11-30T12:10:00.000Z";
const verifiedAt = "2026-11-30T12:20:00.000Z";
const reopenedAt = "2026-11-30T12:30:00.000Z";
const legacyReply = "Resposta anterior sem autoria conhecida";
const pdf = new TextEncoder().encode("%PDF-1.7");
const finding = () => ({
  id: 7, page: 1, author: "Ana", comment: "Conferir ancoragem",
  reply: legacyReply, status: "Aberto",
});
const review = (item) => ({
  name: "A1.pdf", lastFindingId: 7, lastMarkId: 0, findings: [item], marks: [],
});

function legacyFile(version, metadata) {
  const json = new TextEncoder().encode(JSON.stringify(metadata));
  const bytes = new Uint8Array(12 + json.length + pdf.length);
  bytes.set(new TextEncoder().encode(version));
  new DataView(bytes.buffer).setUint32(8, json.length);
  bytes.set(json, 12);
  bytes.set(pdf, 12 + json.length);
  return bytes;
}

test("legado REVISA01 e REVISA02 abre a resposta sem inventar autor ou data", async () => {
  const item = finding();
  const inputs = [
    legacyFile("REVISA01", {
      name: "A1.pdf", items: [{ ...item, kind: "Nota", points: [[0.2, 0.3]] }],
    }),
    legacyFile("REVISA02", review(item)),
  ];
  for (const input of inputs) {
    const loaded = unpack(input);
    assert.deepEqual(loaded.pdf, pdf);
    assert.deepEqual(findingConversation(loaded.review.findings[0]), [
      { field: "reply", value: legacyReply },
    ]);
    const output = pack(pdf, loaded.review);
    assert.equal(await output.slice(0, 8).text(), "REVISA02");
  }
});

test("duas respostas iguais mantêm as duas autorias e a ordem ao reabrir", async () => {
  const item = finding();
  const model = review(item);
  assert.equal(appendFindingReply(item, "  Corrigido Ø.  ", "Bruno", new Date(firstAt)), true);
  assert.equal(item.status, "Respondido");
  assert.equal(appendFindingReply(item, "Corrigido Ø.", "Carla", new Date(secondAt)), true);
  assert.equal(appendFindingReply(item, " \n ", "Carla", new Date(secondAt)), false);
  assert.equal(changeFindingStatus(item, "Verificado", "Ana", { now: new Date(verifiedAt) }), true);
  assert.equal(changeFindingStatus(item, "Aberto", "Ana", {
    reason: "  Conferir detalhe C.  ", now: new Date(reopenedAt),
  }), true);
  assert.equal(changeFindingStatus(item, "Aberto", "Ana"), false);
  assert.throws(() => changeFindingStatus(item, "Encerrado", "Ana"), /Situação inválida/);
  const output = pack(pdf, model);
  assert.equal(await output.slice(0, 8).text(), "REVISA05");
  const loaded = unpack(new Uint8Array(await output.arrayBuffer()));
  const saved = loaded.review.findings[0];
  assert.equal(saved.status, "Aberto");
  assert.equal(saved.reply, "Corrigido Ø.");
  assert.deepEqual(loaded.pdf, pdf);
  assert.deepEqual(findingConversation(saved).map(({ field, value, author, at, reason }) =>
    [field, value, author, at, reason]), [
    ["reply", legacyReply, undefined, undefined, undefined],
    ["reply", "Corrigido Ø.", "Bruno", firstAt, undefined],
    ["status", "Respondido", "Bruno", firstAt, undefined],
    ["reply", "Corrigido Ø.", "Carla", secondAt, undefined],
    ["status", "Verificado", "Ana", verifiedAt, undefined],
    ["status", "Aberto", "Ana", reopenedAt, "Conferir detalhe C."],
  ]);
});

test("mantém a autoria da resposta atual de arquivos REVISA05 sem eventos", () => {
  const item = { ...finding(), replyAttribution: { author: "Bruno", at: firstAt } };
  assert.deepEqual(findingConversation(item), [
    { field: "reply", value: legacyReply, author: "Bruno", at: firstAt },
  ]);
  appendFindingReply(item, "Nova mensagem", "Ana", new Date(secondAt));
  assert.deepEqual(findingConversation(item)[0], {
    field: "reply", value: legacyReply, author: "Bruno", at: firstAt,
  });
});
