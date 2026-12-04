import test from "node:test";
import assert from "node:assert/strict";
import { moveStep, sortSteps } from "../web/src/steps.mjs";

test("steps can move both ways and retain order after a sync shuffle", () => {
  const steps = ["a", "b", "c"].map((id) => ({
    id,
    createdAt: "2026-10-01",
    title: id,
    done: id === "b",
  }));
  const moved = moveStep(steps, "c", "b", "2026-10-02");
  assert.deepEqual(
    sortSteps([...moved].reverse()).map((step) => step.id),
    ["a", "c", "b"],
  );
  assert.equal(moved[2].done, true);
  assert.deepEqual(
    moveStep(moved, "c", "b", "2026-10-03").map((step) => step.id),
    ["a", "b", "c"],
  );
  assert.equal(moveStep(steps, "a", "a", "now"), steps);
  assert.equal(moveStep(steps, "c", "c", "now"), steps);
  assert.equal(steps[2].id, "c");
});
