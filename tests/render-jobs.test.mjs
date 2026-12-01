import test from "node:test";
import assert from "node:assert/strict";
import { createRenderSlot, rasterScale } from "../src/render-jobs.js";
import { createRenderFeedback } from "../src/render-feedback.js";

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

test("mostra espera longa sem piscar nem apagar o aviso de uma página mais nova", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const element = { hidden: true, textContent: "" };
  const feedback = createRenderFeedback(element);
  const quick = feedback.start("Página rápida");
  t.mock.timers.tick(100);
  feedback.finish(quick);
  t.mock.timers.tick(100);
  assert.equal(element.hidden, true);

  const first = feedback.start("Página anterior");
  t.mock.timers.tick(150);
  assert.equal(element.textContent, "Página anterior");
  const next = feedback.start("Página atual");
  feedback.finish(first);
  assert.equal(element.hidden, true);
  t.mock.timers.tick(150);
  assert.deepEqual(element, { hidden: false, textContent: "Página atual" });
  feedback.finish(next);
  assert.deepEqual(element, { hidden: true, textContent: "" });
});
