import assert from "node:assert/strict";
import test from "node:test";
import { viewScale, anchoredScroll, clampZoom } from "../src/viewport-controls.js";

test("ajuste de largura e página considera ambas as dimensões úteis", () => {
  const screen = { width: 836, height: 536 };
  assert.equal(viewScale("fit", { width: 400, height: 800 }, screen), 2);
  assert.equal(viewScale("whole", { width: 400, height: 800 }, screen), .625);
  assert.equal(viewScale("whole", { width: 1600, height: 800 }, screen), .5);
  assert.equal(viewScale("1.5", { width: 400, height: 800 }, screen), 1.5);
});

test("reposiciona a rolagem para manter o ponto sob o ponteiro", () => {
  const paper = { left: -40, top: -50, width: 1200, height: 1600 };
  assert.deepEqual(anchoredScroll({ x:.5, y:.25, clientX: 150, clientY: 200 }, paper, { left: 70, top: 100 }), {
    left: 480, top: 250,
  });
  assert.equal(clampZoom(100), 6);
  assert.equal(clampZoom(0), .05);
});
