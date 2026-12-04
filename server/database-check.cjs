const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { once } = require("node:events");
const mysql = require("mysql2/promise");

// This check creates and drops only its own randomly named database.
if (process.env.LEDGER_RUN_DATABASE_CHECK !== "1") {
  throw new Error(
    "Set LEDGER_RUN_DATABASE_CHECK=1 and DB_HOST/DB_PORT/DB_USER/DB_PASSWORD for a test database server.",
  );
}
const database = `ledger_test_${crypto.randomBytes(8).toString("hex")}`;
process.env.DB_NAME = database;
process.env.APP_PASSWORD = crypto.randomBytes(24).toString("hex");
process.env.SESSION_SECRET = crypto.randomBytes(24).toString("hex");

async function applySchema(connection) {
  const schema = fs
    .readFileSync(path.join(__dirname, "../schema.sql"), "utf8")
    .replace(
      "CREATE DATABASE IF NOT EXISTS ledger ",
      `CREATE DATABASE IF NOT EXISTS ${database} `,
    )
    .replace("USE ledger;", `USE ${database};`);
  let delimiter = ";",
    statement = "";
  for (const line of schema.split(/\r?\n/)) {
    if (line.startsWith("DELIMITER ")) {
      delimiter = line.slice(10).trim();
      continue;
    }
    statement += line + "\n";
    if (statement.trimEnd().endsWith(delimiter)) {
      await connection.query(statement.trimEnd().slice(0, -delimiter.length));
      statement = "";
    }
  }
}

(async () => {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
  });
  let server, db;
  try {
    await applySchema(connection);
    const app = require("./server");
    db = require("./db");
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    async function api(endpoint, method = "GET", body) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api${endpoint}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${process.env.APP_PASSWORD}`,
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      assert.ok(
        response.ok,
        `${method} ${endpoint}: ${response.status} ${await response.clone().text()}`,
      );
      return response.status === 204 ? null : response.json();
    }
    const list = await api("/lists", "POST", { name: "Work" });
    const task = await api(`/lists/${list.id}/tasks`, "POST", {
      title: "Ordered task",
    });
    const a = crypto.randomUUID(),
      b = crypto.randomUUID(),
      timestamp = Date.now();
    await connection.execute(
      "INSERT INTO steps(id,task_id,title,done,created_at,updated_at) VALUES(?,?,?,?,?,?),(?,?,?,?,?,?)",
      [
        a,
        task.id,
        "First",
        false,
        timestamp - 2,
        timestamp - 2,
        b,
        task.id,
        "Second",
        false,
        timestamp - 1,
        timestamp - 1,
      ],
    );
    // Simulate the previous schema with real data, then upgrade twice.
    await connection.query("ALTER TABLE steps DROP COLUMN sort_order");
    await connection.query("ALTER TABLE tasks DROP COLUMN sort_order");
    await connection.query("ALTER TABLE task_archive DROP COLUMN sort_order");
    await connection.query(
      "ALTER TABLE task_archive_steps DROP COLUMN sort_order",
    );
    await applySchema(connection);
    await applySchema(connection);
    let state = await api("/state");
    assert.deepEqual(
      state.tasks[0].steps.map((step) => step.title),
      ["First", "Second"],
    );
    const updatedAt = new Date().toISOString();
    state.tasks[0].position = 7;
    state.tasks[0].updatedAt = updatedAt;
    state.tasks[0].steps = state.tasks[0].steps.map((step) => ({
      ...step,
      position: step.id === b ? 0 : 1,
      updatedAt,
    }));
    state.lists.find((item) => item.id === list.id).name = "Projects";
    state.lists.find((item) => item.id === list.id).updatedAt = updatedAt;
    state = await api("/sync", "POST", state);
    assert.equal(state.tasks[0].position, 7);
    assert.equal(
      state.lists.find((item) => item.id === list.id).name,
      "Projects",
    );
    assert.deepEqual(
      state.tasks[0].steps.map((step) => step.id),
      [b, a],
    );
    const added = await api(`/tasks/${task.id}/steps`, "POST", {
      title: "Third",
    });
    assert.equal(added.position, 2);
    await api(`/steps/${b}`, "PATCH", { title: "Edited second" });
    state = await api("/state");
    assert.equal(state.tasks[0].steps[0].title, "Edited second");
    // Older clients omit position: their edits must preserve the saved order.
    state.tasks[0].steps = state.tasks[0].steps.map(
      ({ position, ...step }) => ({
        ...step,
        updatedAt: new Date().toISOString(),
      }),
    );
    state = await api("/sync", "POST", state);
    assert.deepEqual(
      state.tasks[0].steps.map((step) => step.id),
      [b, a, added.id],
    );
    await api(`/tasks/${task.id}`, "PATCH", {
      repeatRule: "daily",
      dueDate: "2026-12-05",
      done: true,
    });
    state = await api("/state");
    const repeated = state.tasks.find((item) => item.id !== task.id);
    assert.deepEqual(
      repeated.steps.map((step) => step.title),
      ["Edited second", "First", "Third"],
    );
    await api(`/tasks/${task.id}`, "DELETE");
    const archive = await api("/archive");
    assert.deepEqual(
      archive[0].task.steps.map((step) => step.id),
      [b, a, added.id],
    );
    state = await api(`/archive/${task.id}/restore`, "POST");
    assert.equal(state.tasks.find((item) => item.id === task.id).position, 7);
    assert.deepEqual(
      state.tasks
        .find((item) => item.id === task.id)
        .steps.map((step) => step.id),
      [b, a, added.id],
    );
    const target = await api("/lists", "POST", { name: "Home" });
    state = await api("/state");
    state.tasks.find((item) => item.id === task.id).listId = target.id;
    state.tasks.find((item) => item.id === task.id).updatedAt =
      new Date().toISOString();
    state = await api("/sync", "POST", state);
    assert.equal(
      state.tasks.find((item) => item.id === task.id).listId,
      target.id,
    );
    console.log(
      "PASS: fresh schema, legacy upgrade, repeated upgrade, rename, move, step editing/order, legacy clients, repeats, archive and restore",
    );
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
    await connection.query(`DROP DATABASE IF EXISTS ${database}`);
    await connection.end();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
