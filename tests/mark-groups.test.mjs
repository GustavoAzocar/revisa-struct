import assert from "node:assert/strict";
import test from "node:test";
import { linkMark, releaseMarks, startFinding } from "../src/mark-groups.js";
import { pack, unpack } from "../src/review.js";
import { creationBy, recordIntervention } from "../src/authorship.js";
import { appendFindingReply, findingConversation } from "../src/finding-conversation.js";

const geometry = [[0.1, 0.2], [0.3, 0.4]];
const finding = (id, fields = {}) => ({
  id, page: 1, author: "", comment: "", reply: "", status: "Aberto", ...fields,
});
const mark = (id, findingId, kind = "Seta") => ({
  id, page: id === 3 ? 2 : 1, findingId, kind, points: geometry,
});
const review = (findings, marks) => ({
  name: "prancha.pdf", lastFindingId: 4, lastMarkId: 8, findings, marks,
});

test("três marcas compartilham a referência e persistem como um apontamento", async () => {
  const source = review(
    [finding(1, { comment: "Conferir ancoragem" }), finding(2, { reply: "Corrigida" })],
    [mark(1, 1, "Nuvem"), mark(2, 2), mark(3, null, "Nota")],
  );
  const first = linkMark(source, 2, 1);
  const second = linkMark({ ...source, ...first.state }, 3, 1);
  assert.deepEqual(first.conflicts, []);
  assert.equal(second.state.findings.length, 1);
  assert.equal(second.state.findings[0].reply, "Corrigida");
  assert.deepEqual(second.state.marks.map(({ findingId }) => findingId), [1, 1, 1]);
  const result = { ...source, ...second.state };
  const pdf = Uint8Array.of(37, 80, 68, 70);
  const saved = await pack(pdf, result).arrayBuffer();
  assert.deepEqual(unpack(new Uint8Array(saved)), { pdf, review: result });
  assert.equal(source.findings.length, 2);
  assert.deepEqual(source.marks.map(({ findingId }) => findingId), [1, 2, null]);
});

test("mesclar apontamentos respondidos propõe preservar os textos de ambos", () => {
  const target = finding(1, { author: "Ana", comment: "Viga A", reply: "Feito A", status: "Respondido" });
  const from = finding(2, { author: "Bia", comment: "Viga B", reply: "Feito B", status: "Verificado" });
  const source = review([target, from], [mark(1, 1), mark(2, 2)]);
  const plan = linkMark(source, 2, 1);
  assert.deepEqual(plan.conflicts, ["Autor", "Comentário", "Resposta", "Situação"]);
  const [merged] = plan.state.findings;
  assert.equal(merged.author, "Ana");
  assert.match(merged.comment, /Origem de R-02 · Bia · Data não registrada/);
  assert.match(merged.comment, /Viga A[\s\S]+R-02[\s\S]+Viga B[\s\S]+Verificado/);
  assert.match(merged.reply, /Feito A[\s\S]+R-02[\s\S]+Feito B/);
  assert.equal(merged.status, "Respondido");
  assert.deepEqual(source.findings, [target, from]);
  assert.equal(source.marks[1].findingId, 2);
});

test("a fusão mantém o criador do destino e não atribui duas respostas a uma só pessoa", () => {
  const createdAt = "2026-11-29T08:00:00.000Z";
  const target = finding(1, { author: "Ana", createdAt });
  const from = finding(2, { author: "Bia", createdAt: "2026-11-29T09:00:00.000Z" });
  recordIntervention(target, "reply", "Aferido", "Caio", new Date("2026-11-29T12:00:00.000Z"));
  recordIntervention(from, "reply", "Verificado", "Bruno", new Date("2026-11-29T11:00:00.000Z"));
  const source = review([target, from], [mark(1, 1), mark(2, 2)]);
  const [merged] = linkMark(source, 2, 1).state.findings;
  assert.equal(merged.author, "Ana");
  assert.equal(merged.createdAt, createdAt);
  assert.equal(merged.replyAttribution, undefined);
  assert.match(merged.comment, /Origem de R-02 · Bia · 29\/11\/2026.*UTC/);
  assert.deepEqual(merged.events.map(({ author, sourceFindingId }) => [author, sourceFindingId]), [
    ["Bruno", 2], ["Caio", undefined],
  ]);
  assert.deepEqual(findingConversation(merged).map(({ value, author, sourceFindingId }) => [
    value, author, sourceFindingId,
  ]), [["Verificado", "Bruno", 2], ["Aferido", "Caio", undefined]]);
  const noReply = { ...source, findings: [finding(1), from] };
  const [adopted] = linkMark(noReply, 2, 1).state.findings;
  assert.equal(adopted.author, "", "transferir a resposta não infere o autor original");
  assert.equal(adopted.reply, "Verificado");
  assert.deepEqual(adopted.replyAttribution, from.replyAttribution);
});

test("agrupar preserva respostas de texto igual, autoria e mensagens novas ao reabrir", async () => {
  const reply = "Conferido.";
  const target = finding(1, { reply: "Resposta legada", status: "Respondido" });
  const from = finding(2, { reply, status: "Respondido", replyAttribution: {
    author: "Bruno", at: "2026-11-29T11:01:00.000Z",
  } });
  appendFindingReply(target, reply, "Ana", new Date("2026-11-29T11:00:00.000Z"));
  const initial = review([target, from], [mark(1, 1), mark(2, 2)]);
  const result = { ...initial, ...linkMark(initial, 2, 1).state };
  const [combined] = result.findings;
  assert.equal(combined.reply, reply);
  appendFindingReply(combined, "Retorno novo.", "Carla", new Date("2026-11-29T11:02:00.000Z"));
  const pdf = Uint8Array.of(37, 80, 68, 70);
  const document = pack(pdf, result);
  assert.equal(await document.slice(0, 8).text(), "REVISA06");
  const restored = unpack(new Uint8Array(await document.arrayBuffer()));
  assert.deepEqual(restored.pdf, pdf);
  const messages = findingConversation(restored.review.findings[0]);
  assert.deepEqual(messages.map(({ value, author, sourceFindingId }) => [value, author, sourceFindingId]), [
    ["Resposta legada", undefined, undefined],
    [reply, "Ana", undefined],
    [reply, "Bruno", 2],
    ["Retorno novo.", "Carla", undefined],
  ]);
  assert.equal(messages[0].at, undefined);
  assert.equal(target.replyHistory, undefined);
  assert.equal(from.replyHistory, undefined);
});

test("o arquivo não aceita carimbo de autoria incompleto em respostas agrupadas", () => {
  const target = finding(1, { replyHistory: [{ value: "legado", author: "Ana" }] });
  assert.throws(() => pack(Uint8Array.of(37, 80, 68, 70), review([target], [])), /Dados de autoria inválidos/);
});

test("mover parte de um grupo deixa os textos com as marcas restantes", () => {
  const source = review([finding(1), finding(2, { comment: "Texto de origem" })], [
    mark(1, 1), mark(2, 2), mark(3, 2),
  ]);
  const plan = linkMark(source, 2, 1);
  assert.equal(plan.source, null);
  assert.equal(plan.state.findings, source.findings);
  assert.deepEqual(plan.state.marks.map(({ findingId }) => findingId), [1, 1, 2]);
});

test("soltar uma marca ou todas preserva os textos e permite iniciar outro grupo", () => {
  const source = review([finding(1, { reply: "Confirmada" })], [
    mark(1, 1), mark(2, 1), mark(3, 1),
  ]);
  const released = releaseMarks(source, 1, 2);
  assert.deepEqual(released.marks.map(({ findingId }) => findingId), [1, null, 1]);
  const next = { ...source, ...releaseMarks({ ...source, ...released }, 1) };
  assert.equal(next.findings[0].reply, "Confirmada");
  assert.ok(next.marks.every(({ findingId }) => findingId === null));
  const started = startFinding(next, 3);
  assert.equal(started.lastFindingId, 5);
  assert.equal(started.findings[1].page, 2);
  assert.deepEqual(started.marks[2], { ...next.marks[2], findingId: 5 });
});

test("iniciar grupo a partir de uma marca livre mantém a autoria da marca", () => {
  const first = creationBy("Ana", new Date("2026-11-29T09:00:00.000Z"));
  const second = creationBy("Bruno", new Date("2026-11-29T10:00:00.000Z"));
  const free = { ...mark(1, null), ...first };
  const started = startFinding(review([], [free]), 1, second);
  assert.equal(started.findings[0].author, second.author);
  assert.equal(started.findings[0].createdAt, second.createdAt);
  assert.deepEqual(started.marks[0], { ...free, findingId: 5 });
});
