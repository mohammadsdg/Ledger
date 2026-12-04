import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const deploy = fs.readFileSync(
  new URL("../../deploy.sh", import.meta.url),
  "utf8",
);
const bash =
  process.env.LEDGER_TEST_BASH ||
  (process.platform === "win32" ? null : "bash");
const functionText = (name) => {
  const match = deploy.match(
    new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?^\\}`, "m"),
  );
  assert.ok(match, `Missing deployment function: ${name}`);
  return match[0];
};
function run(names, body, env = {}) {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-deploy-"));
  fs.mkdirSync(path.join(fixture, "server"));
  fs.mkdirSync(path.join(fixture, ".git"));
  fs.writeFileSync(
    path.join(fixture, "os-release"),
    `ID=${env.TEST_DISTRO || "ubuntu"}\n`,
  );
  const script = `set -Eeuo pipefail
ROOT_DIR="$FIXTURE"
SERVER_DIR="$FIXTURE/server"
INSTALL_DIR="$FIXTURE/checkout"
REPO_URL=https://example.invalid/ledger.git
SERVICE_NAME=ledger
say() { :; }
fail() { printf '%s\\n' "$*" >&2; exit 1; }
require_command() { command -v "$1" >/dev/null || fail "Missing $1"; }
as_root() { "$@"; }
bash() { "$LEDGER_TEST_BASH" "$@"; }
${names.map(functionText).join("\n").replaceAll("/etc/os-release", '"$FIXTURE/os-release"')}
${body}
`;
  try {
    const result = spawnSync(bash, ["-s"], {
      input: script,
      encoding: "utf8",
      timeout: 15000,
      env: {
        ...process.env,
        ...env,
        FIXTURE: fixture.replaceAll("\\", "/"),
        LEDGER_TEST_BASH: bash,
      },
    });
    const calls = fs.existsSync(path.join(fixture, "calls"))
      ? fs.readFileSync(path.join(fixture, "calls"), "utf8")
      : "";
    return { ...result, calls };
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

const options = { skip: !bash };
test(
  "creating the private environment file restores build file permissions",
  options,
  () => {
    const result = run(
      ["configure_environment"],
      `
ENV_FILE="$FIXTURE/server/.env"
openssl() { printf '%064d\\n' 0; }
chmod() { :; }
as_root() { cat >/dev/null; }
printf '\\n\\nledger-test-password\\n' > "$FIXTURE/answers"
umask 022
configure_environment < "$FIXTURE/answers"
printf 'umask:%s\\n' "$(umask)"
`,
      { SUDO_USER: "" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /umask:0022/);
  },
);
test(
  "build includes development tools even under production omission settings",
  options,
  () => {
    const result = run(
      ["build_app"],
      `npm() { printf '%s|%s\\n' "$*" "$NODE_ENV" >> "$FIXTURE/calls"; }
build_app`,
      { NODE_ENV: "production", npm_config_omit: "dev" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls.trim().split("\n"), [
      "ci --include=dev|production",
      "run build|production",
    ]);
  },
);

test("failed dependency installation stops before the build", options, () => {
  const result = run(
    ["build_app"],
    `npm() { printf '%s\\n' "$*" >> "$FIXTURE/calls"; return 1; }
build_app`,
  );
  assert.notEqual(result.status, 0);
  assert.equal(result.calls.trim(), "ci --include=dev");
});

test("bootstrap installs Git before attempting a fresh clone", options, () => {
  const result = run(
    ["prepare_checkout"],
    `git_ready=0
command() { if [[ "$1" == -v && "$2" == git ]]; then [[ "$git_ready" == 1 ]]; elif [[ "$1" == -v && "$2" == apt-get ]]; then return 0; else builtin command "$@"; fi; }
as_root() { if [[ "$1" == apt-get ]]; then printf 'apt:%s\\n' "\${*:2}" >> "$FIXTURE/calls"; git_ready=1; else "$@"; fi; }
git() { [[ "$git_ready" == 1 ]]; printf 'git:%s\\n' "$1" >> "$FIXTURE/calls"; }
prepare_checkout`,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls.trim().split("\n"), [
    "apt:update",
    "apt:install -y ca-certificates curl git",
    "git:clone",
  ]);
});

test(
  "update finishes with the installer from the newly pulled checkout",
  options,
  () => {
    const result = run(
      ["update_ledger"],
      `load_env() { :; }
git() { printf '%s\\n' 'printf "fresh:%s:%s\\n" "$1" "$LEDGER_UPDATE_RELOADED"' > "$ROOT_DIR/deploy.sh"; }
apply_schema() { fail 'stale installer ran migrations'; }
update_ledger`,
      { LEDGER_UPDATE_RELOADED: "0" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /fresh:update:1/);
  },
);

test(
  "update migrates and builds before restarting an existing capitalized PM2 app",
  options,
  () => {
    const result = run(
      ["pm2_process_name", "update_ledger"],
      `load_env() { :; }
apply_schema() { echo schema >> "$FIXTURE/calls"; }
build_app() { echo build >> "$FIXTURE/calls"; }
systemctl() { return 0; }
pm2() { if [[ "$1" == describe ]]; then [[ "$2" == Ledger ]]; else printf 'pm2:%s\\n' "$*" >> "$FIXTURE/calls"; fi; }
write_service() { fail 'must preserve the existing PM2 app'; }
health_check() { echo health >> "$FIXTURE/calls"; }
update_ledger`,
      { LEDGER_UPDATE_RELOADED: "1" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls.trim().split("\n"), [
      "schema",
      "build",
      "pm2:restart Ledger --update-env",
      "health",
    ]);
  },
);

for (const distro of ["ubuntu", "debian"]) {
  test(
    `fresh ${distro} install selects its database package and starts the database`,
    options,
    () => {
      const result = run(
        ["install_prerequisites"],
        `as_root() { if [[ "$1" == apt-get ]]; then printf 'apt:%s\\n' "\${*:2}" >> "$FIXTURE/calls"; else "$@"; fi; }
systemctl() { if [[ "$1" == list-unit-files ]]; then [[ "$TEST_DISTRO" == ubuntu ]] && echo mysql.service; else printf 'service:%s\\n' "$*" >> "$FIXTURE/calls"; fi; return 0; }
curl() { printf 'curl:%s\\n' "$*" >> "$FIXTURE/calls"; printf ':'; }
bash() { cat >/dev/null; }
install_prerequisites`,
        { TEST_DISTRO: distro },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(
        result.calls,
        new RegExp(
          distro === "ubuntu"
            ? "openssl mysql-server"
            : "openssl default-mysql-server",
        ),
      );
      assert.match(
        result.calls,
        new RegExp(
          `service:enable --now ${distro === "ubuntu" ? "mysql" : "mariadb"}`,
        ),
      );
      assert.match(result.calls, /setup_22\.x/);
    },
  );
}
