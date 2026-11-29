import test from "node:test";
import assert from "node:assert/strict";
import { outlinePage, pageLabel } from "../src/document-navigation.js";

test("resolve destinos nomeados, referências e índices físicos", async () => {
  const ref = { num: 47, gen: 0 };
  const doc = {
    numPages: 4,
    getDestination: async (name) => name === "chapter" ? [ref, { name: "Fit" }] : null,
    getPageIndex: async (item) => {
      assert.deepEqual(item, ref);
      return 2;
    },
  };
  assert.equal(await outlinePage(doc, [1]), 2);
  assert.equal(await outlinePage(doc, "chapter"), 3);
  assert.equal(await outlinePage(doc, "missing"), null);
  assert.equal(await outlinePage(doc, [4]), null);
  assert.equal(await outlinePage(doc, [-1]), null);
  assert.equal(await outlinePage(doc, [{}]), null);
  assert.equal(await outlinePage({ ...doc, getPageIndex: async () => { throw Error("invalid"); } }, [ref]), null);
});

test("mantém o índice físico disponível para rótulos repetidos ou ausentes", () => {
  const labels = ["i", "ii", "1", "1", "", "6", null];
  assert.deepEqual(labels.map((_, i) => pageLabel(labels, i + 1)),
    ["i", "ii", "1", "1", "", "", ""]);
});
