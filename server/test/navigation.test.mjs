import test from "node:test";
import assert from "node:assert/strict";
import { readNavigation } from "../web/src/navigation.mjs";

test("Back from task details restores the list without opening the menu", () => {
  const list = { ledger: true, view: "work" };
  const detail = { ...list, layer: "task", taskId: "task-1" };
  assert.equal(readNavigation(detail).selectedId, "task-1");
  assert.deepEqual(readNavigation(list), {
    view: "work",
    selectedId: null,
    mobileOpen: false,
    newListOpen: false,
    deleteConfirm: null,
  });
});

test("nested task dialogs retain the task; the menu is explicit", () => {
  for (const layer of ["reminder", "due-date", "delete-confirm"]) {
    assert.equal(
      readNavigation({ ledger: true, view: "work", layer, taskId: "task-1" })
        .selectedId,
      "task-1",
    );
  }
  assert.equal(
    readNavigation({ ledger: true, layer: "sidebar" }).mobileOpen,
    true,
  );
  assert.equal(readNavigation(null).view, "today");
});
