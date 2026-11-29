import assert from "node:assert/strict";
import test from "node:test";
import { createReviewHistory, snapshotReview } from "../src/review-history.js";

test("restaura textos, vínculos e geometria e preserva a numeração", () => {
  const history = createReviewHistory();
  const review = { lastFindingId: 2, lastMarkId: 7, findings: [{ id: 1, comment: "Antes" }],
    marks: [{ id: 1, findingId: 1, points: [[0.1, 0.2]] }] };
  history.record(snapshotReview(review));
  review.findings[0].comment = "Depois";
  review.marks[0].findingId = null;
  review.marks[0].points[0][0] = 0.9;
  assert.ok(history.dirty && history.canUndo && !history.canRedo);
  assert.ok(history.undo(review));
  assert.equal(review.findings[0].comment, "Antes");
  assert.deepEqual(review.marks[0], { id: 1, findingId: 1, points: [[0.1, 0.2]] });
  assert.deepEqual([review.lastFindingId, review.lastMarkId], [2, 7]);
  assert.ok(!history.dirty && !history.canUndo && history.canRedo);
  assert.ok(history.redo(review));
  assert.equal(review.findings[0].comment, "Depois");
  assert.deepEqual(review.marks[0], { id: 1, findingId: null, points: [[0.9, 0.2]] });
});

test("nova ação descarta refazer e o histórico reconhece a etapa salva", () => {
  const history = createReviewHistory(2);
  const review = { findings: [], marks: [] };
  for (let id = 1; id <= 3; id++) {
    history.record(snapshotReview(review));
    review.marks.push({ id });
    if (id === 2) history.markSaved();
  }
  assert.ok(history.dirty);
  history.undo(review);
  assert.equal(review.marks.length, 2);
  assert.equal(history.dirty, false);
  history.undo(review);
  assert.equal(review.marks.length, 1);
  assert.equal(history.canUndo, false);
  history.record(snapshotReview(review));
  review.marks.push({ id: 4 });
  assert.equal(history.canRedo, false);
  assert.equal(history.dirty, true);
});
