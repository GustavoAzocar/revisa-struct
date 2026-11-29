import assert from "node:assert/strict";
import test from "node:test";
import { linkMark, releaseMarks, startFinding } from "../src/mark-groups.js";
import { pack, unpack } from "../src/review.js";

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
  assert.equal(merged.author, "Ana · Bia");
  assert.match(merged.comment, /Viga A[\s\S]+R-02[\s\S]+Viga B[\s\S]+Verificado/);
  assert.match(merged.reply, /Feito A[\s\S]+R-02[\s\S]+Feito B/);
  assert.equal(merged.status, "Respondido");
  assert.deepEqual(source.findings, [target, from]);
  assert.equal(source.marks[1].findingId, 2);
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
