import test from "node:test";
import assert from "node:assert/strict";
import { isTaskInView, sortTasks } from "../web/src/taskViews.mjs";

const day = "2026-10-06";
const customTask = {
  listId: "work",
  myDay: null,
  important: false,
  dueDate: null,
  reminderAt: null,
};

test("important tasks come first, with newest tasks first within each priority", () => {
  const tasks = [
    { id: "old", createdAt: "2026-10-01", important: false },
    { id: "priority", createdAt: "2026-09-01", important: true },
    { id: "new", createdAt: "2026-10-02", important: false },
    { id: "new-priority", createdAt: "2026-10-02", important: true },
  ];
  const expected = ["new-priority", "priority", "new", "old"];
  assert.deepEqual(
    sortTasks(tasks).map((task) => task.id),
    expected,
  );
  assert.deepEqual(
    sortTasks([...tasks].reverse()).map((task) => task.id),
    expected,
  );
  assert.equal(tasks[0].id, "old");
  assert.deepEqual(
    sortTasks(
      tasks.map((task) => ({ ...task, important: task.id === "new" })),
    ).map((task) => task.id),
    ["new", "new-priority", "old", "priority"],
  );
});

test("ordinary custom-list tasks stay out of All tasks", () => {
  assert.equal(isTaskInView(customTask, "all", day), false);
  assert.equal(isTaskInView(customTask, "work", day), true);
});

test("tasks created in All tasks remain there", () => {
  assert.equal(
    isTaskInView({ ...customTask, listId: "all" }, "all", day),
    true,
  );
});

test("My Day promotion expires after its calendar date", () => {
  const task = { ...customTask, myDay: day };
  assert.equal(isTaskInView(task, "today", day), true);
  assert.equal(isTaskInView(task, "all", day), true);
  assert.equal(isTaskInView(task, "today", "2026-10-07"), false);
  assert.equal(isTaskInView(task, "all", "2026-10-07"), true);
});

test("unfinished missed My Day tasks remain visible in All tasks", () => {
  assert.equal(
    isTaskInView(
      { ...customTask, myDay: "2026-10-05", done: false },
      "all",
      day,
    ),
    true,
  );
  assert.equal(
    isTaskInView(
      { ...customTask, myDay: "2026-10-05", done: true },
      "all",
      day,
    ),
    false,
  );
});

test("important and planned custom tasks are promoted into All tasks", () => {
  assert.equal(
    isTaskInView({ ...customTask, important: true }, "all", day),
    true,
  );
  assert.equal(
    isTaskInView({ ...customTask, dueDate: "2026-10-10" }, "planned", day),
    true,
  );
  assert.equal(
    isTaskInView(
      { ...customTask, reminderAt: "2026-10-10T09:00:00Z" },
      "all",
      day,
    ),
    true,
  );
});
