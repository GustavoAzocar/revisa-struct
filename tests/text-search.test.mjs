import assert from "node:assert/strict";
import test from "node:test";
import { pageOccurrences, queryTerm, searchDocument } from "../src/text-search.js";

const item = (str, x, width, y = 30, hasEOL = false) => ({
  str, transform: [10, 0, 0, 10, x, y], width, hasEOL,
});

test("encontra palavras fragmentadas sem juntar lacunas ou linhas diferentes", () => {
  const items = [item("ANCO", 5, 24), item("ragem", 29, 30), item("ação", 70, 20),
    item("anco", 5, 24, 12, true), item("ragem", 29, 30, 1)];
  assert.deepEqual(pageOccurrences(items, queryTerm("Ancoragem")), [
    [{ item: 0, start: 0, end: 4 }, { item: 1, start: 0, end: 5 }],
  ]);
  assert.deepEqual(pageOccurrences(items, queryTerm("AcAO")), [[{ item: 2, start: 0, end: 4 }]]);
  assert.deepEqual(pageOccurrences(items, queryTerm("ancoragemação")), []);
});

test("indexa mais de uma ocorrência na mesma folha e em outra", async () => {
  const entries = ["ancoragem ANCORAGEM", "", "ancoragem"];
  const doc = {
    numPages: entries.length,
    async getPage(n) {
      return { streamTextContent: () => new ReadableStream({ start(controller) {
        controller.enqueue({ items: [{ str: entries[n - 1] }] });
        controller.close();
      } }) };
    },
  };
  const { hasText, results } = await searchDocument(doc, "ancoragem", new AbortController().signal);
  assert.equal(hasText, true);
  assert.deepEqual(results.map(r => r.page), [1,1,3]);
});

test("cancela o leitor de texto assim que a consulta é abandonada", async () => {
  let stopped = false;
  let ready;
  const reading = new Promise((resolve) => { ready = resolve; });
  const doc = { numPages: 1, async getPage() {
    return { streamTextContent: () => new ReadableStream({
      pull() { ready(); },
      cancel() { stopped = true; },
    }) };
  } };
  const signal = new AbortController();
  const result = searchDocument(doc, "teste", signal.signal);
  await reading;
  signal.abort();
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(stopped, true);
});
