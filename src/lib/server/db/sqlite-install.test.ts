import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("keeps better-sqlite3 installs compiler-free on npm 11.9.0", () => {
  // Node 24.14.0 ships npm 11.9.0, which ignores allowScripts. npm also drops
  // the driver's gypfile opt-out when it rewrites the lock (npm/cli#9837).
  const lock = JSON.parse(readFileSync(new URL("../../../../package-lock.json", import.meta.url), "utf8"));
  expect(
    lock.packages["node_modules/better-sqlite3"].gypfile,
    'Restore "gypfile": false on node_modules/better-sqlite3 in package-lock.json after updating dependencies.',
  ).toBe(false);
});

// The driver loads its native binding when opening a database.
const working = "module.exports = () => ({ close() {} })";
const broken = "module.exports = () => { throw new Error('Cannot load SQLite') }";

it.each([
  { name: "uses a working prebuild", prebuild: working, compiled: broken, status: 0 },
  { name: "builds when the prebuild cannot load", prebuild: broken, compiled: working, status: 0 },
  { name: "fails if the local build cannot load either", prebuild: broken, compiled: broken, status: 1 },
])("SQLite postinstall $name", ({ prebuild, compiled, status }) => {
  // The Docker builder has only the manifests at npm ci time. Exercise the
  // real lifecycle scripts with a stand-in for the native build.
  const cwd = mkdtempSync(join(tmpdir(), "kener-sqlite-"));
  const driver = join(cwd, "node_modules", "better-sqlite3");
  try {
    copyFileSync(new URL("../../../../package.json", import.meta.url), join(cwd, "package.json"));
    mkdirSync(driver, { recursive: true });
    writeFileSync(join(driver, "package.json"), JSON.stringify({ scripts: { "build-release": "node build.cjs" } }));
    writeFileSync(join(driver, "index.js"), prebuild);
    writeFileSync(join(driver, "compiled.js"), compiled);
    writeFileSync(join(driver, "build.cjs"), "require('node:fs').renameSync('compiled.js', 'index.js')");

    const result = spawnSync("npm run postinstall", { cwd, shell: true, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(status);
    expect(existsSync(join(driver, "compiled.js"))).toBe(prebuild === working);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
