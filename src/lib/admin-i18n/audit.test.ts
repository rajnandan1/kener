import { afterEach, describe, expect, it } from "vitest";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const script = fileURLToPath(new URL("../../../scripts/admin-i18n/audit.mjs", import.meta.url));
const fixtures: string[] = [];
function fixture(key = "{days} Days") {
  const root = mkdtempSync(path.join(tmpdir(), "kener-panel-audit-"));
  fixtures.push(root);
  const files: Record<string, unknown> = {
    "package.json": { version: "4.2.2" },
    "src/lib/admin-i18n/en.json": {
      "{days} Days": "{days} Days",
      "Eval error: {diagnostic}": "Eval error: {diagnostic}",
    },
    "src/lib/admin-i18n/pl.json": { "{days} Days": "{days} dni", "Eval error: {diagnostic}": "Błąd: {diagnostic}" },
    "scripts/admin-i18n/source-inventory.json": { upstream: { version: "4.2.1" }, messages: {} },
    "scripts/admin-i18n/technical-exceptions.json": {},
  };
  for (const [name, value] of Object.entries(files)) {
    const full = path.join(root, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, JSON.stringify(value));
  }
  mkdirSync(path.join(root, "src/routes/(manage)"), { recursive: true });
  mkdirSync(path.join(root, "src/routes/(account)"), { recursive: true });
  writeFileSync(path.join(root, "src/lib/global-constants.ts"), "export default {};");
  writeFileSync(path.join(root, "src/routes/+error.svelte"), "<div></div>");
  writeFileSync(
    path.join(root, "src/routes/(manage)/fixture.svelte"),
    `{ $adminT(${JSON.stringify(key)}, { days: 30, count: 30 }) }`,
  );
  writeFileSync(path.join(root, "src/routes/(account)/diagnostic.ts"), "throw new Error(`Eval error: ${diagnostic}`);");
  return root;
}
function audit(root: string, windowsPaths = false) {
  const args = [script, "--root", root];
  const result = spawnSync(
    process.execPath,
    windowsPaths
      ? [
          "--input-type=module",
          "--eval",
          `import path from "node:path";
const relative = path.relative;
path.relative = (...args) => relative(...args).replaceAll("/", String.fromCharCode(92));
process.argv = ${JSON.stringify([process.execPath, ...args])};
await import(${JSON.stringify(pathToFileURL(script).href)});`,
        ]
      : args,
    { encoding: "utf8" },
  );
  expect(result.stderr).toBe("");
  expect(result.error).toBeUndefined();
  return { status: result.status, report: JSON.parse(result.stdout) };
}
afterEach(() => {
  for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("panel translation audit", () => {
  it("keeps release changes advisory while accepting generated server placeholder names", () => {
    const { status, report } = audit(fixture());
    expect(status).toBe(0);
    expect(report.findings).toEqual([]);
    expect(report.warnings).toEqual([{ kind: "upstream-version-changed", reviewed: "4.2.1", current: "4.2.2" }]);
  });
  it("reports missing management API messages at their source and ignores test fixtures", () => {
    const root = fixture();
    const directory = path.join(root, "src/routes/(manage)/manage/api");
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      path.join(directory, "+server.ts"),
      ['const response = { error: "Missing session" };', 'throw new Error("Missing configuration");'].join("\n"),
    );
    writeFileSync(path.join(directory, "api.test.ts"), 'throw new Error("Test-only message");');
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual(
      ["Missing session", "Missing configuration"].map((text, index) => ({
        kind: "missing-message",
        text,
        line: index + 1,
        file: "src/routes/(manage)/manage/api/+server.ts",
      })),
    );
  });
  it("keeps extraction rules and report paths portable when relative paths use Windows separators", () => {
    const root = fixture();
    const files = {
      "src/lib/alerts/alert-text.ts": 'export function help() { return "Alert details"; }',
      "src/lib/server/services/probe.ts": 'const diagnostic = "Probe unavailable now";',
      "src/lib/server/storedSecrets.ts": 'const fields = { label: "Not a display label" };',
      "src/routes/(manage)/fixture.svelte": "<p>Missing UI text</p>",
    };
    for (const [file, source] of Object.entries(files)) {
      const full = path.join(root, file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, source);
    }
    const { status, report } = audit(root, true);
    expect(status).toBe(1);
    expect(report.findings).toEqual(
      expect.arrayContaining([
        { kind: "missing-message", text: "Alert details", file: "src/lib/alerts/alert-text.ts", line: 1 },
        { kind: "missing-message", text: "Probe unavailable now", file: "src/lib/server/services/probe.ts", line: 1 },
        { kind: "unwrapped-text", text: "Missing UI text", file: "src/routes/(manage)/fixture.svelte", line: 1 },
      ]),
    );
    expect(report.findings).toHaveLength(3);
  });
  it("follows extensionless TypeScript and JavaScript re-exports, directory indexes and mapped .js imports", () => {
    const root = fixture();
    const files = {
      "src/routes/(manage)/fixture.svelte":
        '<script>import { Control } from "$lib/panel-controls";</script><Control />',
      "src/lib/panel-controls.ts": 'export { Control } from "./actions";',
      "src/lib/actions.js": 'export { Control } from "./controls";',
      "src/lib/controls/index.ts": 'export { Control } from "./shared.js";',
      "src/lib/controls/shared.ts": 'export { default as Control } from "./Control.svelte";',
      "src/lib/controls/Control.svelte": '<button>{"Missing UI text"}</button>',
    };
    for (const [file, source] of Object.entries(files)) {
      const full = path.join(root, file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, source);
    }
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([
      { kind: "unwrapped-text", text: "Missing UI text", file: "src/lib/controls/Control.svelte", line: 1 },
    ]);
  });
  it.each(["ts", "js"])("checks static display properties in imported .%s modules at their definition", (extension) => {
    const root = fixture();
    const file = "src/lib/controls." + extension;
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      '<script>import { control } from "$lib/panel-controls";</script><p>{$adminT(control.label, { days: 1 })}</p>',
    );
    writeFileSync(path.join(root, "src/lib/panel-controls.ts"), 'export { control } from "./controls.js";');
    const writeControl = (label: string) =>
      writeFileSync(
        path.join(root, file),
        [
          "export const control = {",
          '  id: "internal",',
          "  tooltip: getTooltip(),",
          '  placeholder: "https://example.com",',
          '  "label": ' + JSON.stringify(label) + (extension === "ts" ? " as const" : ""),
          "};",
        ].join("\n"),
      );
    writeControl("Missing label");
    const missing = audit(root, true);
    expect(missing.status).toBe(1);
    expect(missing.report.findings).toEqual([{ kind: "missing-message", text: "Missing label", file, line: 5 }]);
    writeControl("{days} Days");
    const translated = audit(root);
    expect(translated.status).toBe(0);
    expect(translated.report.findings).toEqual([]);
  });
  it("requires exact placeholder names on imported labels and keeps non-UI exceptions local", () => {
    const root = fixture();
    const file = "src/lib/clientTools.ts";
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      '<script>import { control } from "$lib/clientTools";</script><p>{$adminT(control.message, { days: 1 })}</p>',
    );
    writeFileSync(
      path.join(root, file),
      [
        'function ValidateCronExpression() { return { message: "Unused diagnostic" }; }',
        'export const control = { message: "{count} Days" };',
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([{ kind: "missing-message", text: "{count} Days", file, line: 2 }]);
  });
  it("checks reachable panel labels without treating types or native language names as UI messages", () => {
    const root = fixture();
    const file = "src/lib/admin-i18n/languages.ts";
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      [
        '<script lang="ts">',
        'import type { Config } from "$lib/config";',
        'import { adminLanguages, control } from "$lib/admin-i18n/languages";',
        "</script>",
        "<p>{$adminT(control.label)}</p>",
      ].join("\n"),
    );
    writeFileSync(
      path.join(root, "src/lib/config.ts"),
      'export interface Config {}\nexport const other = { title: "Not used" };',
    );
    writeFileSync(
      path.join(root, file),
      [
        'export const adminLanguages = [{ code: "cs", label: "Čeština" }] as const;',
        "export const control = { label: `Čeština` };",
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([{ kind: "missing-message", text: "Čeština", file, line: 2 }]);
  });
  it("rejects raw toast messages even when the text already has a catalogue entry", () => {
    const root = fixture();
    const file = "src/routes/(manage)/fixture.svelte";
    writeFileSync(
      path.join(root, file),
      [
        "<script>",
        'toast.error("{days} Days");',
        'toast.success(result.message ?? "Saved changes");',
        "toast(`Missing notice`);",
        "</script>",
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([
      { kind: "unwrapped-toast", text: "{days} Days", file, line: 2 },
      { kind: "unwrapped-toast", text: "Saved changes", file, line: 3 },
      { kind: "unwrapped-toast", text: "Missing notice", file, line: 4 },
    ]);
  });
  it("accepts translated and dynamic toast messages and ignores non-message arguments", () => {
    const root = fixture();
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      [
        "<script>",
        'toast.error($adminT("{days} Days", { days: 30 }), { id: "request" });',
        'toast.success(result.message ?? $adminT("{days} Days", { days: 30 }));',
        "toast.info(message);",
        'toast.dismiss("request");',
        'toast[method]("unknown");',
        'console.error("Internal error");',
        "</script>",
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(0);
    expect(report.findings).toEqual([]);
  });
  it("reports static display expressions in markup and visible attributes only", () => {
    const root = fixture();
    const file = "src/routes/(manage)/fixture.svelte";
    writeFileSync(
      path.join(root, file),
      [
        '<p>{"Missing UI text"}</p>',
        '<button title={"Missing tooltip"}></button>',
        "<input placeholder=\"{hint ?? 'Missing hint'}\" />",
        '<p>{ready ? `Missing fallback` : $adminT("{days} Days", { days: 30 })}</p>',
        '<p class={"technical"} title={$adminT("{days} Days", { days: 30 })}>{message}</p>',
        '<pre><span title={"Code tooltip"}>{"Code example"}</span></pre>',
        '<code>{"Example"}</code>',
        '<script lang="ts">const key = "Internal";</script>',
        '<p>{"Missing typed text" as const}</p>',
        '<input aria-label={"Missing label" satisfies string} />',
        '<p>{"Missing assertion"!}</p>',
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([
      { kind: "unwrapped-text", text: "Missing UI text", file, line: 1 },
      { kind: "unwrapped-attribute", text: "Missing tooltip", file, line: 2 },
      { kind: "unwrapped-attribute", text: "Missing hint", file, line: 3 },
      { kind: "unwrapped-text", text: "Missing fallback", file, line: 4 },
      { kind: "unwrapped-text", text: "Missing typed text", file, line: 9 },
      { kind: "unwrapped-attribute", text: "Missing label", file, line: 10 },
      { kind: "unwrapped-text", text: "Missing assertion", file, line: 11 },
    ]);
  });
  it("exempts only reviewed confirmation phrases in mixed placeholders", () => {
    const root = fixture();
    const file = "src/routes/(manage)/fixture.svelte";
    copyFileSync(
      new URL("../../../scripts/admin-i18n/technical-exceptions.json", import.meta.url),
      path.join(root, "scripts/admin-i18n/technical-exceptions.json"),
    );
    writeFileSync(
      path.join(root, file),
      [
        '<input placeholder="delete {monitorTag} data" />',
        "<input placeholder=\"delete {currentPage.page_path || 'home'}\" />",
        '<input placeholder="Missing prefix {monitorTag}" />',
        '<p>{isExternal ? "OIDC" : label}</p>',
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([{ kind: "unwrapped-attribute", text: "Missing prefix", file, line: 3 }]);
  });
  it("reports conditional error fallbacks, shared validation rules and custom errors", () => {
    const root = fixture();
    mkdirSync(path.join(root, "src/lib/server"), { recursive: true });
    writeFileSync(path.join(root, "src/lib/anywhere.ts"), 'export const SQL_DB_TYPE_RULE = "Unsupported database";');
    writeFileSync(
      path.join(root, "src/lib/server/storedSecrets.ts"),
      "class StoredSecretError extends Error { constructor(key: string) { super(`Enter ${key} again`); } }",
    );
    writeFileSync(
      path.join(root, "src/routes/(account)/login.ts"),
      'const errorMessage = error instanceof Error ? error.message : "Signup failed";',
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings.map((item: { text: string }) => item.text).sort()).toEqual([
      "Enter {value0} again",
      "Signup failed",
      "Unsupported database",
    ]);
  });
  it("reports account errors and the password storage error without scanning unrelated repositories", () => {
    const root = fixture();
    const files = {
      "src/routes/(account)/account/forgot/api/password-reset/+server.ts":
        'const LINK_STOPPED = "This password reset link no longer works. Please request a new one.";\nlet errorMessage = "User does not exist";\nconst INTERNAL = "Not a display message";',
      "src/routes/(account)/account/invitation/api/accept-invitation/+server.ts":
        'const ALREADY_ACCEPTED = "This invitation has already been accepted";',
      "src/lib/server/db/repositories/users.ts":
        'throw new Error("The password could not be saved because of a database error");',
      "src/lib/server/db/repositories/internal.ts": 'throw new Error("Internal repository failure");',
    };
    for (const [file, source] of Object.entries(files)) {
      const full = path.join(root, file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, source);
    }
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual(
      expect.arrayContaining([
        {
          kind: "missing-message",
          text: "This password reset link no longer works. Please request a new one.",
          file: "src/routes/(account)/account/forgot/api/password-reset/+server.ts",
          line: 1,
        },
        {
          kind: "missing-message",
          text: "User does not exist",
          file: "src/routes/(account)/account/forgot/api/password-reset/+server.ts",
          line: 2,
        },
        {
          kind: "missing-message",
          text: "This invitation has already been accepted",
          file: "src/routes/(account)/account/invitation/api/accept-invitation/+server.ts",
          line: 1,
        },
        {
          kind: "missing-message",
          text: "The password could not be saved because of a database error",
          file: "src/lib/server/db/repositories/users.ts",
          line: 1,
        },
      ]),
    );
    expect(report.findings).toHaveLength(4);
  });
  it("rejects a literal key whose placeholder name differs from the catalogue", () => {
    const { status, report } = audit(fixture("{count} Days"));
    expect(status).toBe(1);
    expect(report.findings).toContainEqual(expect.objectContaining({ kind: "missing-message", text: "{count} Days" }));
  });
  it("reports missing literal keys in conditional, String and nullish branches", () => {
    const root = fixture();
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      [
        '{ $adminT(condition ? "{days} Days" : "Missing conditional", { days: 30 }) }',
        '{ $adminT(String(condition ? "{days} Days" : "Missing String branch"), { days: 30 }) }',
        '{ $adminT(String(message ?? (condition ? "{days} Days" : "Missing fallback")), { days: 30 }) }',
        '{ $adminT(message || "Missing logical fallback") }',
        "{ $adminT(ready && `Missing template`) }",
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual(
      [
        "Missing conditional",
        "Missing String branch",
        "Missing fallback",
        "Missing logical fallback",
        "Missing template",
      ].map((text, index) => ({
        kind: "missing-message",
        text,
        file: "src/routes/(manage)/fixture.svelte",
        line: index + 1,
      })),
    );
  });
  it("reports missing required placeholder arguments", () => {
    const root = fixture();
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      [
        '{ $adminT("{days} Days") }',
        '{ $adminT("{days} Days", { wrong: 30 }) }',
        '{ $adminT("{days} Days", { days: undefined }) }',
        '{ $adminT(condition ? "{days} Days" : "Eval error: {diagnostic}", { days: 30 }) }',
        '{ $adminT(String(message ?? "Eval error: {diagnostic}"), {}) }',
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual(
      [
        { text: "{days} Days", missing: ["days"] },
        { text: "{days} Days", missing: ["days"] },
        { text: "{days} Days", missing: ["days"] },
        { text: "Eval error: {diagnostic}", missing: ["diagnostic"] },
        { text: "Eval error: {diagnostic}", missing: ["diagnostic"] },
      ].map((item, index) => ({
        kind: "missing-call-placeholder",
        ...item,
        file: "src/routes/(manage)/fixture.svelte",
        line: index + 1,
      })),
    );
  });
  it("accepts shared, shorthand and dynamic placeholder arguments without guessing their keys", () => {
    const root = fixture();
    writeFileSync(
      path.join(root, "src/routes/(manage)/fixture.svelte"),
      [
        '{ $adminT(condition ? "{days} Days" : "Eval error: {diagnostic}", { days, diagnostic, extra: value }) }',
        '{ $adminT("{days} Days", { ["days"]: value }) }',
        '{ $adminT("{days} Days", { days }) }',
        '{ $adminT("{days} Days", values) }',
        '{ $adminT("{days} Days", { ...values, extra: value }) }',
        '{ $adminT("{days} Days", { [field]: value }) }',
        '{ $adminT(String(message ?? ""), { unrelated: value }) }',
      ].join("\n"),
    );
    const { status, report } = audit(root);
    expect(status).toBe(0);
    expect(report.findings).toEqual([]);
  });
  it("audits additional language files and rejects missing translations", () => {
    const root = fixture();
    writeFileSync(path.join(root, "src/lib/admin-i18n/fr.json"), JSON.stringify({ "{days} Days": "{days} jours" }));
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.summary.languages).toEqual(["en", "fr", "pl"]);
    expect(report.findings).toContainEqual(
      expect.objectContaining({ kind: "empty-or-missing-translation", locale: "fr", text: "Eval error: {diagnostic}" }),
    );
  });
  it("rejects a placeholder renamed in every catalogue but not in the message key", () => {
    const root = fixture();
    for (const [locale, days, diagnostic] of [
      ["en", "{count} Days", "Eval error: {diagnostic}"],
      ["pl", "{count} dni", "Błąd: {diagnostic}"],
    ]) {
      writeFileSync(
        path.join(root, `src/lib/admin-i18n/${locale}.json`),
        JSON.stringify({ "{days} Days": days, "Eval error: {diagnostic}": diagnostic }),
      );
    }
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([{ kind: "placeholder-mismatch", locale: "en", text: "{days} Days" }]);
  });
  it("reports placeholder mistakes in any additional language", () => {
    const root = fixture();
    writeFileSync(
      path.join(root, "src/lib/admin-i18n/fr.json"),
      JSON.stringify({ "{days} Days": "{count} jours", "Eval error: {diagnostic}": "Erreur: {diagnostic}" }),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toContainEqual(
      expect.objectContaining({ kind: "placeholder-mismatch", locale: "fr", text: "{days} Days" }),
    );
  });
  it("accepts Polish Host and a shared command while requiring French wording for Host", () => {
    const root = fixture();
    for (const name of ["technical-exceptions.json", "locale-exceptions.json"]) {
      copyFileSync(
        new URL(`../../../scripts/admin-i18n/${name}`, import.meta.url),
        path.join(root, "scripts/admin-i18n", name),
      );
    }
    const common = { Host: "Host", "delete {monitorTag}": "delete {monitorTag}" };
    for (const [locale, days, diagnostic] of [
      ["en", "{days} Days", "Eval error: {diagnostic}"],
      ["pl", "{days} dni", "Błąd: {diagnostic}"],
      ["fr", "{days} jours", "Erreur : {diagnostic}"],
    ]) {
      writeFileSync(
        path.join(root, `src/lib/admin-i18n/${locale}.json`),
        JSON.stringify({ ...common, "{days} Days": days, "Eval error: {diagnostic}": diagnostic }),
      );
    }
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toEqual([{ kind: "unreviewed-identical-translation", locale: "fr", text: "Host" }]);
  });
  it("limits reviewed identical wording to its registered language", () => {
    const root = fixture();
    const french = { "{days} Days": "{days} Days", "Eval error: {diagnostic}": "Erreur: {diagnostic}" };
    writeFileSync(path.join(root, "src/lib/admin-i18n/fr.json"), JSON.stringify(french));
    writeFileSync(
      path.join(root, "scripts/admin-i18n/locale-exceptions.json"),
      JSON.stringify({ fr: { "{days} Days": "Reviewed fixture wording for French only" } }),
    );
    expect(audit(root).status).toBe(0);
    writeFileSync(
      path.join(root, "src/lib/admin-i18n/pl.json"),
      JSON.stringify({ ...french, "Eval error: {diagnostic}": "Błąd: {diagnostic}" }),
    );
    const { status, report } = audit(root);
    expect(status).toBe(1);
    expect(report.findings).toContainEqual(
      expect.objectContaining({ kind: "unreviewed-identical-translation", locale: "pl", text: "{days} Days" }),
    );
  });
});
