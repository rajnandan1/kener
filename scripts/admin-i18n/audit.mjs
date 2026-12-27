/** Read-only translation audit. Does not rewrite application source or catalogues. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "svelte/compiler";
import ts from "typescript";
import { extractServerStrings } from "./extract-server-strings.mjs";

const rootIndex = process.argv.indexOf("--root");
if (rootIndex >= 0 && !process.argv[rootIndex + 1]) throw new Error("--root requires a directory");
const root =
  rootIndex < 0 ? fileURLToPath(new URL("../../", import.meta.url)) : path.resolve(process.argv[rootIndex + 1]);
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const catalogues = Object.fromEntries(
  fs
    .readdirSync(path.join(root, "src/lib/admin-i18n"))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => [file.slice(0, -5), JSON.parse(read(`src/lib/admin-i18n/${file}`))]),
);
const english = catalogues.en;
if (!english) throw new Error("The English panel catalogue is required");
const baseline = JSON.parse(read("scripts/admin-i18n/source-inventory.json"));
const constantsAst = ts.createSourceFile(
  "global-constants.ts",
  read("src/lib/global-constants.ts"),
  ts.ScriptTarget.Latest,
  true,
);
const globalLabels = new Map();
for (const statement of constantsAst.statements) {
  if (!ts.isExportAssignment(statement) || !ts.isObjectLiteralExpression(statement.expression)) continue;
  for (const item of statement.expression.properties) {
    if (ts.isPropertyAssignment(item) && ts.isStringLiteralLike(item.initializer)) {
      globalLabels.set(item.name.getText(constantsAst).replace(/["']/g, ""), item.initializer.text);
    }
  }
}

const exceptions = JSON.parse(read("scripts/admin-i18n/technical-exceptions.json"));
const localeExceptionFile = path.join(root, "scripts/admin-i18n/locale-exceptions.json");
const localeExceptions = fs.existsSync(localeExceptionFile)
  ? JSON.parse(fs.readFileSync(localeExceptionFile, "utf8"))
  : {};
function reviewedIdentical(locale, key) {
  const reason = localeExceptions[locale]?.[key];
  return Object.hasOwn(exceptions, key) || (typeof reason === "string" && reason.trim().length > 0);
}
const normalize = (value) => value.replace(/\s+/g, " ").trim();
const canonical = (value) => normalize(value).replace(/\{[a-zA-Z]\w*\}/g, "{}");
const tokens = (value) => [...value.matchAll(/\{([a-zA-Z]\w*)\}/g)].map((match) => match[1]).sort();
const known = new Set(Object.keys(english).map(canonical));
const exactKeys = new Set(Object.keys(english).map(normalize));
const findings = [];
const warnings = [];
const occurrences = [];
function record(text, file, kind, line) {
  text = normalize(text);
  if (/[A-Za-z]/.test(text)) occurrences.push({ text, file, kind, line });
}
function checkMessage(text, file, kind, line) {
  record(text, file, kind, line);
  const exists = kind === "translation-call" ? exactKeys.has(normalize(text)) : known.has(canonical(text));
  if (!exists) findings.push({ kind: "missing-message", text, file, line });
}
function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}
function resolve(from, specifier) {
  const target = specifier.startsWith("$lib/")
    ? path.join(root, "src/lib", specifier.slice(5))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : null;
  if (!target) return null;
  return [
    target,
    target.replace(/\.js$/, ".ts"),
    target + ".js",
    target + ".ts",
    target + "/index.ts",
    target + "/index.js",
  ].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
}
const queue = ["src/routes/(manage)", "src/routes/(account)"]
  .flatMap((directory) => walk(path.join(root, directory)))
  .filter((file) => file.endsWith(".svelte"));
queue.push(path.join(root, "src/routes/+error.svelte"));
const visited = new Set();
const components = [];
while (queue.length) {
  const file = queue.pop();
  if (visited.has(file) || /\.(?:test|spec|harness)\./.test(file)) continue;
  visited.add(file);
  const source = fs.readFileSync(file, "utf8");
  if (file.endsWith(".svelte")) components.push(file);
  for (const match of source.matchAll(/(?:import|export)\s[\s\S]*?\sfrom\s*["']([^"']+)["']/g)) {
    const dependency = resolve(file, match[1]);
    if (dependency?.startsWith(path.join(root, "src/"))) queue.push(dependency);
  }
}
const uiProperties = new Set([
  "label",
  "title",
  "description",
  "placeholder",
  "help",
  "helpText",
  "tooltip",
  "subtitle",
  "message",
  "emptyMessage",
]);
const visibleAttributes = new Set([
  "title",
  "placeholder",
  "aria-label",
  "aria-description",
  "alt",
  "label",
  "description",
  "tooltip",
  "emptyMessage",
  "loadingText",
]);
function technical(text) {
  return (
    !/[A-Za-z]/.test(text) ||
    Object.hasOwn(exceptions, text) ||
    /^(?:https?:|\/|\$lib\/|@|#)/.test(text) ||
    /\.(?:svelte|js|ts)$/.test(text)
  );
}
function staticMessages(node) {
  if (["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression"].includes(node?.type))
    return staticMessages(node.expression);
  if (node?.type === "Literal" && typeof node.value === "string") return [node.value];
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) return [node.quasis[0].value.cooked];
  if (node?.type === "LogicalExpression" && node.operator === "&&") return staticMessages(node.right);
  if (node?.type === "ConditionalExpression")
    return [...staticMessages(node.consequent), ...staticMessages(node.alternate)];
  if (node?.type === "LogicalExpression" && ["??", "||"].includes(node.operator))
    return [...staticMessages(node.left), ...staticMessages(node.right)];
  if (node?.type === "CallExpression" && node.callee?.name === "String" && node.arguments.length === 1)
    return staticMessages(node.arguments[0]);
  return [];
}
const toastMessageMethods = new Set(["error", "success", "info", "warning", "loading", "message"]);
function displaysToastMessage(callee) {
  if (callee.type === "Identifier") return callee.name === "toast";
  if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier" || callee.object.name !== "toast")
    return false;
  return toastMessageMethods.has(callee.computed ? callee.property.value : callee.property.name);
}
function parameterNames(node) {
  if (!node) return new Set();
  if (node?.type !== "ObjectExpression") return null;
  const names = new Set();
  for (const property of node.properties) {
    // A spread or a computed dynamic key can provide any name.
    if (property.type !== "Property") return null;
    if (property.value.type === "Identifier" && property.value.name === "undefined") continue;
    if (!property.computed && property.key.type === "Identifier") names.add(property.key.name);
    else if (property.key.type === "Literal") names.add(property.key.value);
    else return null;
  }
  return names;
}
function inspect(node, source, file, ancestors = []) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((child) => inspect(child, source, file, ancestors));
    return;
  }
  const line = () => source.slice(0, node.start).split("\n").length;
  const literal = (item) => item?.type === "Literal" && typeof item.value === "string";
  if (node.type === "CallExpression" && displaysToastMessage(node.callee)) {
    for (const raw of staticMessages(node.arguments[0])) {
      const text = normalize(raw);
      if (!technical(text)) findings.push({ kind: "unwrapped-toast", text, file, line: line() });
    }
  }
  if (node.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "$adminT") {
    const parameters = parameterNames(node.arguments[1]);
    for (const text of new Set(staticMessages(node.arguments[0]))) {
      if (!normalize(text)) continue;
      checkMessage(text, file, "translation-call", line());
      if (parameters && exactKeys.has(normalize(text))) {
        const missing = [...new Set(tokens(text))].filter((name) => !parameters.has(name));
        if (missing.length) findings.push({ kind: "missing-call-placeholder", text, missing, file, line: line() });
      }
    }
  }
  if (
    node.type === "Property" &&
    uiProperties.has(node.key?.name ?? node.key?.value) &&
    literal(node.value) &&
    !technical(node.value.value)
  ) {
    checkMessage(node.value.value, file, "display-property", line());
  }
  if (
    node.type === "Property" &&
    uiProperties.has(node.key?.name ?? node.key?.value) &&
    node.value?.type === "MemberExpression" &&
    node.value.object?.name === "GC" &&
    !node.value.computed &&
    globalLabels.has(node.value.property?.name)
  ) {
    checkMessage(globalLabels.get(node.value.property.name), file, "display-constant", line());
  }
  // Match exact confirmation phrases before inspecting their individual text and expression parts.
  if (node.type === "Attribute" && node.name === "placeholder" && Array.isArray(node.value) && node.value.length > 1) {
    const phrase = source.slice(node.value[0].start, node.value.at(-1).end);
    if (Object.hasOwn(exceptions, phrase)) return;
  }
  if (node.type === "Text" || node.type === "ExpressionTag") {
    const parent = ancestors.at(-1);
    const isText = parent?.type === "Fragment";
    const isAttribute = parent?.type === "Attribute" && visibleAttributes.has(parent.name);
    const inCode = ancestors.some(
      (ancestor) => ancestor.type === "StyleDirective" || ["code", "pre", "script", "style"].includes(ancestor.name),
    );
    if ((isText || isAttribute) && !inCode) {
      const values = node.type === "Text" ? [node.data] : staticMessages(node.expression);
      for (const raw of values) {
        const text = normalize(raw);
        if (technical(text) || (isText && ["Polski", "English"].includes(text))) continue;
        findings.push({ kind: isText ? "unwrapped-text" : "unwrapped-attribute", text, file, line: line() });
      }
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (["loc", "metadata", "parent", "name_loc"].includes(key)) continue;
    if (value && typeof value === "object") inspect(value, source, file, [...ancestors, node]);
  }
}
for (const absolute of components) {
  const file = path.relative(root, absolute).replaceAll("\\", "/");
  const source = fs.readFileSync(absolute, "utf8");
  try {
    inspect(parse(source, { modern: true }), source, file);
  } catch (error) {
    findings.push({ kind: "parse-error", file, message: error.message });
  }
}
for (const row of extractServerStrings(root)) checkMessage(row.text, row.file, row.category, row.line);
for (const [text, origins] of Object.entries(baseline.messages)) {
  if (!known.has(canonical(text))) findings.push({ kind: "missing-baseline-message", text, origins });
  for (const origin of origins)
    if (origin.file && !fs.existsSync(path.join(root, origin.file)))
      findings.push({ kind: "stale-inventory-path", text, file: origin.file });
}
for (const [locale, catalogue] of Object.entries(catalogues)) {
  for (const key of new Set([...Object.keys(english), ...Object.keys(catalogue)])) {
    const reference = locale === "en" ? key : english[key];
    if (
      typeof english[key] !== "string" ||
      !english[key].trim() ||
      typeof catalogue[key] !== "string" ||
      !catalogue[key].trim()
    )
      findings.push({ kind: "empty-or-missing-translation", locale, text: key });
    else if (JSON.stringify(tokens(reference)) !== JSON.stringify(tokens(catalogue[key])))
      findings.push({ kind: "placeholder-mismatch", locale, text: key });
    else if (locale !== "en" && english[key] === catalogue[key] && !reviewedIdentical(locale, key))
      findings.push({ kind: "unreviewed-identical-translation", locale, text: key });
  }
}
const version = JSON.parse(read("package.json")).version;
if (version !== baseline.upstream.version)
  warnings.push({ kind: "upstream-version-changed", reviewed: baseline.upstream.version, current: version });
const uniqueFindings = [...new Map(findings.map((item) => [JSON.stringify(item), item])).values()];
const report = {
  schemaVersion: 1,
  upstream: baseline.upstream,
  summary: {
    catalogueMessages: Object.keys(english).length,
    componentsScanned: components.length,
    sourceOccurrences: occurrences.length,
    findings: uniqueFindings.length,
    warnings: warnings.length,
    languages: Object.keys(catalogues),
  },
  findings: uniqueFindings,
  warnings,
  occurrences,
};
const reportIndex = process.argv.indexOf("--report");
if (reportIndex >= 0) {
  const output = process.argv[reportIndex + 1];
  if (!output) throw new Error("--report requires a file path");
  fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
}
console.log(JSON.stringify({ summary: report.summary, findings: uniqueFindings, warnings }, null, 2));
if (uniqueFindings.length) process.exitCode = 1;
