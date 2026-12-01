import assert from "node:assert/strict";
import test from "node:test";
import { createDraftTracker, draftKey, reviewWithDraftText } from "../src/drafts.js";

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

test("checkpoint inclui texto em edição sem modificar o histórico da sessão", async () => {
  const finding = { id: 1, comment: "Conferir", events: [{ field: "comment", value: "Conferir" }] };
  const mark = { id: 1, kind: "Chamada", text: "Junta" };
  const review = { findings: [finding], marks: [mark] };
  const initial = structuredClone(review);
  const now = new Date("2026-01-01T00:00:00Z");
  const draft = reviewWithDraftText(review, {
    record: finding, key: "comment", value: "Conferir ancoragem",
  }, "Ana", now);
  assert.equal(draft.findings[0].comment, "Conferir ancoragem");
  assert.deepEqual(draft.findings[0].events.at(-1), {
    field: "comment", previous: "Conferir", value: "Conferir ancoragem", author: "Ana", at: now.toISOString(),
  });
  const callout = reviewWithDraftText(review, { record: mark, key: "text", value: "Junta A" }, "Ana");
  assert.equal(callout.marks[0].text, "Junta A");
  assert.equal(reviewWithDraftText(review, { record: finding, key: "comment", value: "Conferir" }, "Ana"), review);
  assert.deepEqual(review, initial);
});
