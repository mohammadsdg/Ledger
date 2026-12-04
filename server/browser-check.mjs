import { chromium } from "playwright";
import express from "express";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import assert from "node:assert/strict";
const server = express()
  .use(express.static(fileURLToPath(new URL("./dist", import.meta.url))))
  .listen(0, "127.0.0.1");
await once(server, "listening");
const baseURL = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium
  .launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
    headless: true,
  })
  .catch((error) => {
    server.close();
    throw error;
  });
const stamp = "2026-12-01T10:00:00.000Z";
const makeTask = (id, title, important, createdAt = stamp) => ({
  id,
  title,
  important,
  createdAt,
  updatedAt: createdAt,
  listId: "work",
  done: false,
  note: "",
  myDay: null,
  dueDate: null,
  reminderAt: null,
  steps:
    id === "priority"
      ? [
          {
            id: "step-a",
            taskId: id,
            title: "First step",
            done: false,
            createdAt: stamp,
            updatedAt: stamp,
          },
          {
            id: "step-b",
            taskId: id,
            title: "Second step",
            done: false,
            createdAt: stamp,
            updatedAt: stamp,
          },
        ]
      : [],
});
async function setup(mobile = false, authenticated = true) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1000 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: "block",
  });
  let state = {
    lists: [
      { id: "all", name: "Tasks", createdAt: stamp, updatedAt: stamp },
      { id: "work", name: "Work", createdAt: stamp, updatedAt: stamp },
      { id: "home", name: "Home", createdAt: stamp, updatedAt: stamp },
    ],
    tasks: [
      makeTask("old", "Old task", false),
      makeTask("priority", "Priority task", true),
      makeTask("new", "New task", false, "2026-12-02T10:00:00.000Z"),
    ],
    deletedTasks: [],
    deletedSteps: [],
    deletedLists: [],
  };
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/status")
      return route.fulfill({ json: { authenticated } });
    if (path === "/api/auth/login") {
      authenticated = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (path === "/api/sync") {
      const incoming = JSON.parse(route.request().postData());
      if (incoming.lists.length) state = incoming;
    }
    return route.fulfill({ json: state });
  });
  await page.goto(baseURL);
  return { page, context, errors, getState: () => state };
}
async function waitFor(condition) {
  for (let i = 0; i < 50; i++) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out waiting for condition");
}
async function heading(page, name) {
  await page.getByRole("heading", { name, exact: true }).waitFor();
}
try {
  {
    const { page, context } = await setup(false, false);
    await heading(page, "Ledger");
    assert.equal(
      await page.locator(".loginCard p, .loginCard small").count(),
      0,
    );
    await page.getByLabel("Password", { exact: true }).fill("password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await heading(page, "My Day");
    await context.close();
    console.log("PASS: minimal login and sign-in");
  }
  for (const mobile of [false, true]) {
    const { page, context, errors, getState } = await setup(mobile);
    await heading(page, "My Day");
    async function navigate(name) {
      if (mobile)
        await page.getByRole("button", { name: "Open navigation" }).click();
      await page
        .getByRole("navigation", { name: "Your lists" })
        .getByRole("button", { name: new RegExp(`^${name}`) })
        .first()
        .click();
      await heading(page, name);
    }
    await navigate("Work");
    const titles = () => page.locator(".taskRow .taskTitle").allTextContents();
    assert.deepEqual(await titles(), ["Priority task", "New task", "Old task"]);
    assert.equal(
      await page.locator(".taskMeta").filter({ hasText: "Work" }).count(),
      0,
    );
    const input = page.getByRole("textbox", { name: "Add a task to Work" });
    await input.fill("Fresh task");
    await page.locator(".quickAdd button").click();
    await waitFor(async () => (await titles()).includes("Fresh task"));
    assert.equal(
      await input.evaluate((el) => el === document.activeElement),
      true,
    );
    assert.deepEqual((await titles()).slice(0, 2), [
      "Priority task",
      "Fresh task",
    ]);
    const freshRow = page.locator(".taskRow").filter({ hasText: "Fresh task" });
    await freshRow
      .getByRole("button", { name: "Mark important", exact: true })
      .click();
    await waitFor(async () => (await titles())[0] === "Fresh task");
    await freshRow
      .getByRole("button", { name: "Remove from Important", exact: true })
      .click();
    await freshRow
      .getByRole("button", { name: "Mark complete", exact: true })
      .click();
    await waitFor(async () => !(await titles()).includes("Fresh task"));
    await page.getByRole("button", { name: /Completed/ }).click();
    await freshRow
      .getByRole("button", { name: "Mark incomplete", exact: true })
      .click();
    await waitFor(async () => (await titles()).includes("Fresh task"));
    await page
      .getByRole("button", { name: "Open Priority task", exact: true })
      .click();
    await page
      .getByLabel("Step title", { exact: true })
      .first()
      .fill("Edited step");
    await page.getByLabel("Step title", { exact: true }).first().press("Enter");
    await waitFor(
      () =>
        getState().tasks.find((task) => task.id === "priority").steps[0]
          .title === "Edited step",
    );
    const stepInput = page.getByLabel("Step title", { exact: true }).first();
    await stepInput.fill("Discard this edit");
    await stepInput.press("Escape");
    assert.equal(await stepInput.inputValue(), "Edited step");
    assert.equal(await page.locator(".detailPane").count(), 1);
    await page
      .getByRole("button", { name: "Move Second step up", exact: true })
      .click();
    await waitFor(
      async () =>
        (await page
          .getByLabel("Step title", { exact: true })
          .first()
          .inputValue()) === "Second step",
    );
    await page.reload();
    await page.getByLabel("Step title", { exact: true }).first().waitFor();
    assert.equal(
      await page.getByLabel("Step title", { exact: true }).first().inputValue(),
      "Second step",
    );
    if (mobile)
      await page.getByRole("button", { name: "Back to list" }).click();
    else await page.keyboard.press("Escape");
    await waitFor(
      async () => (await page.locator(".detailPane").count()) === 0,
    );
    await heading(page, "Work");
    assert.equal(await page.locator(".sidebar.open").count(), 0);
    await page
      .getByRole("button", { name: "Open Priority task", exact: true })
      .click();
    await page.getByRole("button", { name: "Due date", exact: false }).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await waitFor(async () => (await page.getByRole("dialog").count()) === 0);
    assert.equal(await page.locator(".detailPane").count(), 1);
    await page.goBack();
    await waitFor(
      async () => (await page.locator(".detailPane").count()) === 0,
    );
    await heading(page, "Work");
    if (mobile) {
      await page.getByRole("button", { name: "Open navigation" }).click();
      await page.keyboard.press("Escape");
      await heading(page, "My Day");
      assert.equal(await page.locator(".sidebar.open").count(), 0);
      await navigate("Work");
      await page.getByRole("button", { name: "Actions for Old task" }).click();
    } else
      await page
        .locator(".taskRow")
        .filter({ hasText: "Old task" })
        .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Home", exact: true }).click();
    await waitFor(async () => !(await titles()).includes("Old task"));
    assert.equal(
      getState().tasks.find((task) => task.id === "old").listId,
      "home",
    );
    await page
      .getByRole("searchbox", { name: "Find a task in this list" })
      .fill("fresh");
    assert.deepEqual(await titles(), ["Fresh task"]);
    await page.getByRole("searchbox").fill("");
    if (mobile)
      await page.getByRole("button", { name: "Open navigation" }).click();
    await page
      .getByRole("button", { name: "Rename Work", exact: true })
      .click();
    await page.getByLabel("List name", { exact: true }).fill("Projects");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await waitFor(
      () =>
        getState().lists.find((list) => list.id === "work").name === "Projects",
    );
    if (mobile)
      await page.getByRole("button", { name: "Back to tasks" }).click();
    await heading(page, "Projects");
    await page.getByRole("button", { name: "Actions for Fresh task" }).click();
    await page
      .getByRole("menuitem", { name: "Delete task", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete task", exact: true })
      .click();
    await waitFor(async () => !(await titles()).includes("Fresh task"));
    await waitFor(
      async () => (await page.locator(".detailPane").count()) === 0,
    );
    await heading(page, "Projects");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.deepEqual(errors, []);

    await context.close();
    console.log(
      `PASS: ${mobile ? "mobile" : "desktop"} ordering, focus, metadata, step editing/reordering, Escape, Back, nested dialogs, task move, search, rename, overflow`,
    );
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
