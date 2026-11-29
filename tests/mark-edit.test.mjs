import assert from "node:assert/strict";
import test from "node:test";
import { adjustedPoints, handleAt, selectionHandles } from "../src/mark-edit.js";

test("limita a translação da marca inteira sem deformar um traço livre", () => {
  const points = [[0.25, 0.25], [0.5, 0.375], [0.625, 0.75]];
  assert.deepEqual(adjustedPoints(points, [1, -1]), [
    [0.625, 0], [0.875, 0.125], [1, 0.5],
  ]);
  assert.deepEqual(points, [[0.25, 0.25], [0.5, 0.375], [0.625, 0.75]]);
  const atEdge = [[0, 0.25], [0.5, 0.75]];
  assert.equal(adjustedPoints(atEdge, [-1, 0]), atEdge);
});

test("ajusta cada ponta da seta mantendo o outro extremo fixo", () => {
  const points = [[0.25, 0.25], [0.5, 0.5]];
  const [tail, tip] = selectionHandles({ kind: "Seta", points });
  assert.deepEqual(adjustedPoints(points, [-0.125, 0.25], tail), [
    [0.125, 0.5], [0.5, 0.5],
  ]);
  assert.deepEqual(adjustedPoints(points, [1, -1], tip), [
    [0.25, 0.25], [1, 0],
  ]);
});

test("ajusta os quatro cantos sem trocar a âncora em caixas invertidas", () => {
  const points = [[0.75, 0.75], [0.25, 0.25]];
  for (const kind of ["Retângulo", "Nuvem", "Destaque"]) {
    const handles = selectionHandles({ kind, points });
    assert.deepEqual(handles.map(({ point }) => point), [
      [0.75, 0.75], [0.25, 0.75], [0.75, 0.25], [0.25, 0.25],
    ]);
    assert.deepEqual(adjustedPoints(points, [0.125, 0.125], handles[1]), [
      [0.75, 0.875], [0.375, 0.25],
    ]);
    assert.deepEqual(adjustedPoints(points, [0.75, 0.75], handles[3]), [
      [0.75, 0.75], [1, 1],
    ]);
  }
});

test("abre uma forma antiga de um ponto e mantém a âncora original", () => {
  const points = [[0.25, 0.25]];
  const handles = selectionHandles({ kind: "Seta", points });
  const tip = handleAt(handles, points[0], 500, 700);
  assert.equal(tip, handles[1]);
  assert.equal(adjustedPoints(points, [0, 0], tip), points);
  assert.deepEqual(adjustedPoints(points, [0.25, 0.25], tip), [
    [0.25, 0.25], [0.5, 0.5],
  ]);
});

test("usa a mesma tolerância visual nas alças em escalas diferentes", () => {
  const points = [[0.25, 0.25], [0.75, 0.5]];
  const handles = selectionHandles({ kind: "Seta", points });
  for (const width of [300, 1200]) {
    assert.equal(handleAt(handles, [0.75 + 5 / width, 0.5], width, 800), handles[1]);
    assert.equal(handleAt(handles, [0.75 + 10 / width, 0.5], width, 800), null);
  }
  for (const kind of ["Nota", "Caneta"]) {
    assert.deepEqual(selectionHandles({ kind, points }), []);
  }
});

test("preserva a ponta ancorada e impede a inversão da caixa de uma chamada", () => {
  const points = [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]];
  const [tip, topLeft] = selectionHandles({ kind: "Chamada", points });
  assert.deepEqual(adjustedPoints(points, [-0.125, 0.25], tip), [
    [0.125, 0.5], [0.5, 0.5], [0.75, 0.75],
  ]);
  const next = adjustedPoints(points, [1, 1], topLeft);
  assert.deepEqual(next[0], points[0]);
  assert.ok(next[1][0] < next[2][0] && next[1][1] < next[2][1]);
});
