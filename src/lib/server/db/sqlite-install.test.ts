import { readFileSync } from "node:fs";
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
