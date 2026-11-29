import test from "node:test";
import assert from "node:assert/strict";
import { createRenderSlot, rasterScale } from "../src/render-jobs.js";

test("cancela a etapa anterior ao iniciar outra ou fechar o visualizador", async () => {
  const slot = createRenderSlot();
  const canceled = [];
  const task = (name) => {
    const { promise, resolve } = Promise.withResolvers();
    return {
      promise,
      cancel() {
        canceled.push(name);
        resolve();
      },
    };
  };
  const first = slot.start();
  const bitmap = first.wait(task("bitmap"));
  const last = slot.start();
  await bitmap;
  assert.equal(first.active, false);
  assert.equal(last.active, true);
  const text = last.wait(task("texto"));
  slot.cancel();
  await text;
  assert.equal(last.active, false);
  assert.deepEqual(canceled, ["bitmap", "texto"]);
  const finished = slot.start();
  await finished.wait({ promise: Promise.resolve(), cancel: () => assert.fail("etapa concluída") });
  slot.cancel();
});

test("limita dimensões e pixels arredondados mesmo com resolução alta", () => {
  assert.equal(rasterScale(400, 600, 2), 2);
  for (const [width, height] of [[7152, 5052], [5052, 7152], [3800, 3800], [32, 9200]]) {
    const scale = rasterScale(width, height, 4);
    const w = Math.ceil(width * scale);
    const h = Math.ceil(height * scale);
    assert.ok(w <= 3600 && h <= 3600);
    assert.ok(w * h <= 8_000_000);
  }
});
