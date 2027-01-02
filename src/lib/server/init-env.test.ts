import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { expect, it, onTestFinished } from "vitest";

function setup() {
  const cwd = mkdtempSync(join(tmpdir(), "kener-env-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  copyFileSync(new URL("../../../.env-min.example", import.meta.url), join(cwd, ".env-min.example"));
  const script = fileURLToPath(new URL("../../../scripts/init-env.js", import.meta.url));
  return {
    file: join(cwd, ".env"),
    run: () => spawnSync(process.execPath, [script], { cwd, encoding: "utf8" }),
  };
}

it("creates a private .env with a different key for each installation", () => {
  const keys = [setup(), setup()].map(({ file, run }) => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    const env = parseEnv(readFileSync(file, "utf8"));
    expect(env.KENER_SECRET_KEY).toMatch(/^[a-f0-9]{64}$/);
    expect(result.stdout + result.stderr).not.toContain(env.KENER_SECRET_KEY);
    expect(env.REDIS_URL).toBe("redis://localhost:6379");
    expect(env.ORIGIN).toBe("http://localhost:3000");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o077).toBe(0);
    return env.KENER_SECRET_KEY;
  });
  expect(keys[0]).not.toBe(keys[1]);
});

it("refuses to rotate keys or replace an existing configuration", () => {
  const { file, run } = setup();
  const original = "KENER_SECRET_KEY=existing\nPORT=5050\n";
  writeFileSync(file, original);
  const result = run();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Kept the existing .env");
  expect(readFileSync(file, "utf8")).toBe(original);
});
