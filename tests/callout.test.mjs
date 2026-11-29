import assert from "node:assert/strict";
import test from "node:test";
import { createCalloutBox, minimumCalloutBox, wrapCalloutText } from "../src/callout.js";
import { adjustedPoints, handleAt, selectionHandles } from "../src/mark-edit.js";
import { appendMarks, createReview, pack, unpack } from "../src/review.js";

const kind = "Chamada";
const sheet = { kind, width: 800, height: 1000 };
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} ≠ ${b}`);

test("translada só a caixa para os dois lados da ponta e respeita as bordas", () => {
  const points = [[0.5, 0.5], [0.625, 0.375], [0.875, 0.625]];
  const left = adjustedPoints(points, [-0.5, 0], null, sheet);
  assert.deepEqual(left, [[0.5, 0.5], [0.125, 0.375], [0.375, 0.625]]);
  assert.deepEqual(adjustedPoints(left, [0.5, 0], null, sheet), points);
  assert.deepEqual(adjustedPoints(points, [1, -1], null, sheet),
    [[0.5, 0.5], [0.75, 0], [1, 0.25]]);
  assert.deepEqual(adjustedPoints(points, [-1, 1], null, sheet),
    [[0.5, 0.5], [0, 0.75], [0.25, 1]]);
});

test("a ponta tem a própria alça mesmo quando coincide com um canto da caixa", () => {
  const points = [[0.5, 0.5], [0.5, 0.5], [0.75, 0.75]];
  const handles = selectionHandles({ kind, points });
  const hit = handleAt(handles, points[0], sheet.width, sheet.height);
  assert.equal(hit, handles[0]);
  assert.deepEqual(adjustedPoints(points, [-0.25, 0], hit, sheet),
    [[0.25, 0.5], [0.5, 0.5], [0.75, 0.75]]);
});

test("usa o lado menor da folha para impor dimensões mínimas no redimensionamento", () => {
  const points = [[0.125, 0.125], [0.375, 0.375], [0.75, 0.75]];
  const [, corner] = selectionHandles({ kind, points });
  for (const [width, height] of [[600, 842], [1160, 820], [1200, 1684]]) {
    const [[ax, ay], [x, y], [right, bottom]] = adjustedPoints(
      points, [1, 1], corner, { kind, width, height },
    );
    const [minX, minY] = minimumCalloutBox(width, height);
    assert.deepEqual([ax, ay], points[0]);
    assert.deepEqual([right, bottom], points[2]);
    approx(right - x, minX);
    approx(bottom - y, minY);
  }
  const legacy = [points[0], [0.5, 0.5], [0.505, 0.505]];
  const [, legacyCorner] = selectionHandles({ kind, points: legacy });
  assert.deepEqual(adjustedPoints(legacy, [1, 1], legacyCorner, sheet), legacy);
});

test("um clique posiciona a caixa ao lado da ponta, inclusive perto da borda", () => {
  const [[left, top], [right, bottom]] = createCalloutBox([0.97, 0.99], 800, 1000, true);
  assert.ok(right < 0.97);
  assert.ok(left >= 0 && top >= 0);
  assert.equal(bottom, 1);
  const [near] = createCalloutBox([0.05, 0.15], 800, 1000, true);
  assert.ok(near[0] > 0.05);
});

test("quebra parágrafos manualmente, normaliza acentos e divide termos longos", () => {
  const rows = wrapCalloutText("Ação Ø e γ\r\n\nancoragemverificada", 8, (row) => [...row].length);
  assert.deepEqual(rows, ["Ação Ø e", "γ", "", "ancorage", "mverific", "ada"]);
  assert.ok(rows.every((row) => [...row].length <= 8));
});

test("reabre a chamada agrupada com caixa, ponta e texto distintos do comentário", async () => {
  const review = createReview("Prancha.pdf");
  const comment = "Revisar ancoragem";
  const finding = appendMarks(review, 1, [{ kind: "Nota", points: [[0.25, 0.25]] }], "new", { comment });
  const points = [[0.42, 0.42], [0.65, 0.42], [0.95, 0.48]];
  const text = "Conferir a ancoragem\nAço Ø16 · γ";
  appendMarks(review, 1, [{ kind, points, text }], finding.id);
  const pdf = Uint8Array.of(37, 80, 68, 70);
  const bytes = new Uint8Array(await pack(pdf, review).arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.slice(0, 8)), "REVISA02");
  assert.deepEqual(unpack(bytes), { review, pdf });
  assert.equal(review.marks[1].findingId, review.findings[0].id);
  assert.equal(review.findings[0].comment, comment);
});
