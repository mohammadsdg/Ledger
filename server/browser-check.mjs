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
  page.setDefaultTimeout(12000);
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
async function touch(page, points, hold = 0) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [points[0]],
  });
  if (hold) await new Promise((resolve) => setTimeout(resolve, hold));
  for (const point of points.slice(1))
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point],
    });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await client.detach();
}
async function drag(page, source, target, mobile) {
  const from = await source.boundingBox(),
    to = await target.boundingBox();
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  if (mobile) {
    const points = Array.from({ length: 14 }, (_, i) => ({
      x: start.x + ((end.x - start.x) * i) / 13,
      y: start.y + ((end.y - start.y) * i) / 13,
    }));
    await touch(page, points, 250);
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 8, start.y, { steps: 2 });
    await page.mouse.move(end.x, end.y, { steps: 14 });
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  await waitFor(
    async () =>
      (await page
        .locator(".dragOverlay .taskRow, .dragOverlay .stepRow")
        .count()) === 0,
  );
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
    assert.equal(await page.getByRole("searchbox").count(), 0);
    assert.equal(await page.locator(".taskMenuButton, .listAction").count(), 0);
    if (mobile)
      await page.getByRole("button", { name: "Add task", exact: true }).click();
    await input.fill("Fresh task");
    await page.locator(".quickAdd button[type=submit]").click();
    await waitFor(async () => (await titles()).includes("Fresh task"));
    assert.equal(
      await input.evaluate((el) => el === document.activeElement),
      true,
    );
    assert.deepEqual((await titles()).slice(0, 2), [
      "Priority task",
      "Fresh task",
    ]);
    if (mobile)
      await page.getByRole("button", { name: "Close task entry" }).click();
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
    await drag(
      page,
      page.getByRole("button", { name: "Open Old task", exact: true }),
      page.getByRole("button", { name: "Open New task", exact: true }),
      mobile,
    );
    await waitFor(
      async () =>
        JSON.stringify(await titles()) ===
        JSON.stringify(["Priority task", "Fresh task", "Old task", "New task"]),
    );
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
    await drag(
      page,
      page.getByRole("button", { name: "Drag Second step", exact: true }),
      page.getByRole("button", { name: "Drag Edited step", exact: true }),
      mobile,
    );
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
      const row = await page
        .getByRole("button", { name: "Open Priority task", exact: true })
        .boundingBox();
      const y = row.y + row.height / 2;
      await touch(page, [
        { x: 140, y },
        { x: 190, y: y + 1 },
        { x: 250, y: y + 2 },
        { x: 320, y: y + 2 },
      ]);
      await page.locator(".sidebar.open").waitFor();
      await page.keyboard.press("Escape");
      await heading(page, "My Day");
      assert.equal(await page.locator(".sidebar.open").count(), 0);
      await navigate("Work");
      await page
        .locator(".taskRow")
        .filter({ hasText: "Old task" })
        .click({ button: "right" });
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
      .getByRole("button", { name: "Search tasks", exact: true })
      .click();
    await page
      .getByRole("searchbox", { name: "Find a task in this list" })
      .fill("fresh");
    assert.deepEqual(await titles(), ["Fresh task"]);
    await page.getByRole("searchbox").fill("");
    await page
      .getByRole("button", { name: "Close search", exact: true })
      .click();
    assert.equal(await page.getByRole("searchbox").count(), 0);
    if (mobile)
      await page.getByRole("button", { name: "Open navigation" }).click();
    const workLink = page
      .getByRole("navigation", { name: "Your lists" })
      .getByRole("button", { name: /^Work/ });
    if (mobile) {
      await workLink.scrollIntoViewIfNeeded();
      const box = await workLink.boundingBox();
      await touch(page, [{ x: box.x + 70, y: box.y + box.height / 2 }], 650);
    } else await workLink.click({ button: "right" });
    await page
      .getByRole("menuitem", { name: "Rename list", exact: true })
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
    await page
      .locator(".taskRow")
      .filter({ hasText: "Fresh task" })
      .click({ button: "right" });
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

    if (process.env.LEDGER_SCREENSHOT_DIR)
      await page.screenshot({
        path: `${process.env.LEDGER_SCREENSHOT_DIR}/${mobile ? "mobile" : "desktop"}.png`,
      });
    await context.close();
    console.log(
      `PASS: ${mobile ? "mobile" : "desktop"} mouse/touch drag-and-drop, optional search, clean controls, mobile capture, center swipe, step editing, Back, rename, and persistence`,
    );
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
