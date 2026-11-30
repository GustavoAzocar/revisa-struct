import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { createReview, defaultStyle, pack, paint, unpack } from "../src/review.js";

const thin = { color: "#1676aa", width: 2, opacity: 0.55 };
const thick = { ...thin, width: 8 };
const arrow = (style, id = 1, findingId = null) => ({
  id, findingId, page: 1, kind: "Seta", points: [[0.15, 0.35], [0.85, 0.35]],
  ...(style && { style }),
});

test("cor, opacidade e proporção das espessuras se mantêm em dois níveis de zoom", () => {
  for (const width of [2, 8]) {
    const counts = [];
    for (const zoom of [1, 2]) {
      const canvas = createCanvas(680 * zoom, 680 * zoom);
      const ctx = canvas.getContext("2d");
      paint(ctx, arrow({ ...thin, width }), canvas.width, canvas.height);
      const x = 340 * zoom;
      const y = 238 * zoom;
      const color = ctx.getImageData(x, y, 1, 1).data;
      for (const [i, channel] of [22, 118, 170, 140].entries())
        assert.ok(Math.abs(color[i] - channel) <= 2, [...color].join(","));
      const band = ctx.getImageData(x, y - 16, 1, 32).data;
      const count = band.filter((alpha, index) => index % 4 === 3 && alpha > 100).length;
      assert.ok(Math.abs(count - width * zoom) <= 1);
      counts.push(count);
    }
    assert.equal(counts[1], counts[0] * 2);
  }
});

test("a revisão conserva dois estilos distintos no grupo e a aparência de marcas antigas", async () => {
  const review = createReview("memorial.pdf");
  review.lastFindingId = 7;
  review.lastMarkId = 3;
  review.findings.push({
    id: 7, page: 1, author: "", comment: "Ancoragem", reply: "", status: "Aberto",
  });
  review.marks.push(arrow(thin, 1, 7), arrow(thick, 2, 7), arrow(undefined, 3));
  const pdf = Uint8Array.of(37, 80, 68, 70);
  const first = unpack(new Uint8Array(await pack(pdf, review).arrayBuffer()));
  assert.deepEqual(first, { pdf, review });
  assert.equal(first.review.marks[2].style, undefined);
  const raster = (mark) => {
    const canvas = createCanvas(680, 680);
    const ctx = canvas.getContext("2d");
    paint(ctx, mark, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  assert.deepEqual(raster(first.review.marks[2]), raster(arrow(defaultStyle("Seta"), 3)));
});
