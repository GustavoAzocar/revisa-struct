import assert from "node:assert/strict";
import test from "node:test";
import { pack, unpack } from "../src/review.js";
const pdf = new Uint8Array([37, 80, 68, 70, 0, 255, 10]);
const item = {
  id: 1,
  page: 1,
  author: "Lúcia",
  comment: "Conferir Ø",
  reply: "",
  kind: "Seta",
  status: "Aberto",
  points: [
    [0, 0.25],
    [0.5, 1],
  ],
};
const encoded = async (items) =>
  new Uint8Array(await pack(pdf, { name: "Memória.pdf", items }).arrayBuffer());
test("preserva o PDF byte a byte e os apontamentos Unicode", async () => {
  assert.deepEqual(unpack(await encoded([item])), {
    pdf,
    review: { name: "Memória.pdf", items: [item] },
  });
});
test("rejeita arquivos truncados, coordenadas inválidas e IDs duplicados", async () => {
  const bytes = await encoded([item]);
  assert.throws(() => unpack(bytes.subarray(0, 12)));
  for (const invalid of [[item, item], [{ ...item, points: [[2, 0]] }]]) {
    const bytes = await encoded(invalid);
    assert.throws(() => unpack(bytes));
  }
});
