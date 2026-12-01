import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { reportDetails } from "../src/report-details.js";
import { paint } from "../src/review.js";

const ctx = createCanvas(1, 1).getContext("2d");
const page = { width: 2384, height: 1684 };
const mark = (kind, points, rest = {}) => ({ kind, points, findingId: 7, ...rest });
const contains = (b, x, y) => b.left <= x && b.top <= y && b.right >= x && b.bottom >= y;

test("traz margem dentro da folha para nota de canto, nuvem e chamada", () => {
  const corner = mark("Nota", [[0, 0]]);
  const [detail] = reportDetails(ctx, page, [corner]);
  assert.equal(detail.bounds.left, 0);
  assert.equal(detail.bounds.top, 0);
  assert.ok(detail.bounds.right - detail.bounds.left >= 120);

  const group = [
    mark("Nuvem", [[.40, .43], [.48, .53]]),
    mark("Chamada", [[.35, .49], [.50, .48], [.62, .57]], { text: "Conferir junta" }),
  ];
  const [combined] = reportDetails(ctx, page, group);
  assert.deepEqual(combined.marks, group);
  assert.ok(contains(combined.bounds, .35 * page.width, .49 * page.height));
  assert.ok(contains(combined.bounds, .62 * page.width, .57 * page.height));
});

test("separa marcas espalhadas e preserva os dois extremos de uma seta longa", () => {
  const far = [mark("Nota", [[.10, .13]]), mark("Nota", [[.91, .89]])];
  assert.deepEqual(reportDetails(ctx, page, far).map(({ marks }) => marks), far.map((m) => [m]));
  const arrow = mark("Seta", [[.07, .08], [.91, .88]]);
  const [overview, start, end] = reportDetails(ctx, page, [arrow]);
  assert.equal(overview.kind, "overview");
  assert.ok(contains(overview.bounds, .07 * page.width, .08 * page.height));
  assert.ok(contains(overview.bounds, .91 * page.width, .88 * page.height));
  assert.ok(contains(start.bounds, .07 * page.width, .08 * page.height));
  assert.ok(contains(end.bounds, .91 * page.width, .88 * page.height));
  assert.ok([start, end].every(({ bounds }) => bounds.bottom - bounds.top < 220));
});

test("recortes mantêm o contorno e o ponto da nota sem cobrir o detalhe com a etiqueta", () => {
  const canvas = createCanvas(680, 680);
  const context = canvas.getContext("2d");
  const rectangle = mark("Retângulo", [[.02, .02], [.11, .08]]);
  const alpha = (x, y) => context.getImageData(x, y, 1, 1).data[3];

  paint(context, rectangle, 680, 680);
  assert.equal(alpha(30, 5), 255);
  context.clearRect(0, 0, 680, 680);
  paint(context, rectangle, 680, 680, { showLabel: false });
  assert.equal(alpha(30, 5), 0);
  assert.ok(alpha(13, 34) > 0);

  paint(context, mark("Nota", [[.2, .2]]), 680, 680, { showLabel: false });
  assert.ok(alpha(136, 136) > 0);
  assert.equal(alpha(150, 127), 0);
});
