import assert from "node:assert/strict";
import test from "node:test";
import { linkedViewportPose, linkedViewportScale } from "../src/linked-viewports.js";

test("expressa posição na página exibida e zoom em relação ao ajuste de largura", () => {
  const pose = linkedViewportPose(
    { left: 100, top: 80, width: 636, height: 400 },
    { left: -182, top: -180, width: 1200, height: 920 },
  );
  assert.deepEqual(pose, { x: .5, y: .5, zoom: 2 });
  assert.equal(linkedViewportScale(pose, 536, 1000), 1);
  assert.equal(linkedViewportScale(pose, 636, 750), 1.6);
});

test("limita coordenadas na página quando a área mostra espaço externo", () => {
  const pose = linkedViewportPose(
    { left: 0, top: 0, width: 96, height: 100 },
    { left: 70, top: 60, width: 160, height: 180 },
  );
  assert.deepEqual(pose, { x: 0, y: 0, zoom: 1.6 });
  assert.equal(linkedViewportScale({ zoom: 100 }, 336, 100), 6);
});
