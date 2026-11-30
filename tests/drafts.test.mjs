import assert from "node:assert/strict";
import test from "node:test";
import { createDraftTracker, draftKey } from "../src/drafts.js";

test("identifica o conteúdo e diferencia um PDF da revisão gravada", async () => {
  const a = new TextEncoder().encode("conteúdo A");
  const b = new TextEncoder().encode("conteúdo B");
  assert.equal(await draftKey(a, false), await draftKey(a.slice(), false));
  assert.notEqual(await draftKey(a, false), await draftKey(b, false));
  assert.notEqual(await draftKey(a, false), await draftKey(a, true));
});

test("checkpoint usa o estado mais recente e limpar preserva uma versão escrita por outra aba", async () => {
  const stored = new Map();
  const tracker = createDraftTracker({
    read: async (key) => stored.get(key),
    put: async (key, draft) => { stored.set(key, draft); },
    remove: async (key, stamp) => {
      if (stored.get(key)?.stamp === stamp) stored.delete(key);
    },
  }, () => {}, 60_000);
  tracker.open("origem");
  tracker.schedule(() => ({ comment: "anterior" }));
  tracker.schedule(() => ({ comment: "confirmado" }));
  await tracker.checkpoint();
  assert.equal(stored.get("origem").review.comment, "confirmado");
  stored.set("origem", { stamp: "outra aba" });
  await tracker.clear();
  assert.deepEqual(stored.get("origem"), { stamp: "outra aba" });
});

test("falha de quota fica visível e o próximo checkpoint pode recuperar", async () => {
  const statuses = [];
  let full = true;
  const tracker = createDraftTracker({
    put: async () => { if (full) throw new DOMException("cheio", "QuotaExceededError"); },
  }, (message) => statuses.push(message), 60_000);
  tracker.open("origem");
  tracker.schedule(() => ({ name: "R00.pdf" }));
  await tracker.checkpoint();
  assert.match(statuses.at(-1), /armazenamento local cheio/iu);
  full = false;
  tracker.schedule(() => ({ name: "R00.pdf" }));
  await tracker.checkpoint();
  assert.match(statuses.at(-1), /rascunho local atualizado/iu);
});
