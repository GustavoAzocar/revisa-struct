import assert from "node:assert/strict";
import test from "node:test";
import { createPagePairs } from "../src/page-pairs.js";

test("corrige o pareamento físico inicial depois de uma inserção e uma remoção", () => {
  const pairs = createPagePairs(4, 5);
  assert.deepEqual(pairs.rows(), [[1, 1], [2, 2], [3, 3], [4, 4], [null, 5]]);
  assert.equal(pairs.set(1, null), true);
  assert.equal(pairs.set(2, 3), true);
  assert.equal(pairs.set(3, 4), true);
  assert.deepEqual(pairs.rows(), [[1, null], [2, 3], [3, 4], [4, null], [null, 1], [null, 2], [null, 5]]);
  assert.equal(pairs.get(3), 4);
});

test("rejeita páginas inválidas sem alterar pares e cada sessão parte de seu documento", () => {
  const pairs = createPagePairs(3, 2);
  assert.equal(pairs.set(1, 0), false);
  assert.equal(pairs.set(0, 1), false);
  assert.equal(pairs.set(2, 3), false);
  assert.equal(pairs.set(2, 1.5), false);
  assert.deepEqual(pairs.rows(), [[1, 1], [2, 2], [3, null]]);
  pairs.set(3, 1);
  assert.deepEqual(createPagePairs(3, 1).rows(), [[1, 1], [2, null], [3, null]]);
});
