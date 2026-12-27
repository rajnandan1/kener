import { HEARTBEAT_SECRET_RULE } from "$lib/anywhere";
import english from "./en.json";
import { diagnosticFields, expandedMessages, statusAlertDescription } from "./expanded-messages";
import { getAdminLanguage, isAdminLocale, type AdminLocale } from "./languages";

export type { AdminLocale } from "./languages";
import { interpolate, type AdminMessageValues } from "./interpolate";
export type { AdminMessageValues } from "./interpolate";

const fallbackMessages: Record<string, string> = english;
const normalize = (message: string): string => message.replace(/\s+/g, " ").trim();
export const maxDiagnosticLength = 2048;
const patterns = [...expandedMessages]
  .sort((a, b) => b.length - a.length)
  .map((message) => {
    const names: string[] = [];
    const escaped = message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = escaped.replace(/\\\{([a-zA-Z][a-zA-Z0-9_]*)\\\}/g, (_, name: string) => {
      const field = diagnosticFields.get(message)?.[names.length];
      names.push(name);
      return field ? "(" + field + ")" : "([\\s\\S]*?)";
    });
    return { message, names, expression: new RegExp("^" + expression.replace(/\s+/g, "\\s+") + "$") };
  });

const hostPatterns = patterns.filter(({ message }) => message.startsWith("Host {value0}"));
// A failed request may include a Node network diagnostic before Kener's Eval error.
// Keep the original error code, address and port, and never split unrelated logs.
const networkError =
  /^(?:(?:getaddrinfo|connect|read|write|syscall|query[A-Z]+) E[A-Z0-9_]+(?: [^|\r\n]*)?|socket hang up|Network Error)$/;

function translateCompoundDiagnostic(locale: AdminLocale, message: string): string | undefined {
  if (message.startsWith("Host ") && message.includes("; ")) {
    const hosts = message.split("; ");
    if (!hostPatterns.some(({ expression }) => hosts.every((entry) => expression.test(entry)))) return message;
    return hosts.map((entry) => translateSingle(locale, entry)).join("; ");
  }

  // Split once. Further separators can be part of the evaluation details.
  const separator = message.indexOf(" | Eval ");
  if (separator < 0) return undefined;
  const request = message.slice(0, separator);
  const knownRequest = /^(?:Request timed out|Unknown error|Request failed with status code \d{3})$/.test(request);
  if (request && !knownRequest && !networkError.test(request)) return undefined;

  const evaluation = message.slice(separator + 3);
  // The latency warning is catalogued with its original leading pipe.
  const suffix = "| " + evaluation;
  const detail = Object.hasOwn(fallbackMessages, suffix)
    ? translateSingle(locale, suffix).replace(/^\|\s*/, "")
    : translateSingle(locale, evaluation);
  if (detail === evaluation) return message;
  if (!request) return detail;
  return (knownRequest ? translateSingle(locale, request) : request) + " | " + detail;
}

/** Pure formatting; values are rendered as text by Svelte, never interpreted as HTML. */
export function translateAdmin(locale: AdminLocale, message: string, values: AdminMessageValues = {}): string {
  if (typeof message !== "string" || !message) return message;
  // Bound pattern matching on raw monitor output without truncating the displayed diagnostic.
  if (locale !== "en" && message.length > maxDiagnosticLength && Object.keys(values).length === 0) return message;
  if (locale !== "en" && (message.includes("; ") || message.includes(" | Eval ")) && Object.keys(values).length === 0) {
    return translateCompoundDiagnostic(locale, message) ?? translateSingle(locale, message);
  }
  return translateSingle(locale, message, values);
}

function translateSingle(locale: AdminLocale, message: string, values: AdminMessageValues = {}): string {
  const key = normalize(message);
  const dictionary: Record<string, string> = getAdminLanguage(locale).messages;
  const direct = Object.hasOwn(dictionary, key)
    ? dictionary[key]
    : Object.hasOwn(fallbackMessages, key)
      ? fallbackMessages[key]
      : undefined;
  if (direct !== undefined) return interpolate(direct, values);
  if (locale !== "en" && Object.keys(values).length === 0) {
    for (const pattern of patterns) {
      const match = message.match(pattern.expression);
      if (!match) continue;
      const extracted: AdminMessageValues = {};
      // Repeated fields in Kener's uptime description must agree. Keep unrelated text intact.
      for (const [index, name] of pattern.names.entries()) {
        // Only alert descriptions use {value}. Padding on a stored threshold is not part of the number.
        const value = name === "value" ? match[index + 1].trim() : match[index + 1];
        if (Object.hasOwn(extracted, name) && extracted[name] !== value) return message;
        extracted[name] = value;
      }
      if (pattern.message === statusAlertDescription) {
        extracted.value = dictionary[extracted.value] ?? extracted.value;
      }
      if (pattern.message === "Heartbeat secret breaks the rule. {value0}" && match[1] === HEARTBEAT_SECRET_RULE) {
        extracted.value0 = translateSingle(locale, match[1]);
      }
      return interpolate(dictionary[pattern.message] ?? pattern.message, extracted);
    }
  }
  return interpolate(message, values);
}

export function resolveAdminLocale(cookie: string | undefined, acceptLanguage: string | null | undefined): AdminLocale {
  if (isAdminLocale(cookie)) return cookie;
  const languages = (acceptLanguage ?? "")
    .split(",")
    .map((item, order) => {
      const [tag, ...parameters] = item
        .toLowerCase()
        .split(";")
        .map((part) => part.trim());
      const quality = parameters.find((part) => part.startsWith("q="));
      const q = quality === undefined ? 1 : Number(quality.slice(2));
      return { tag, q: Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0, order };
    })
    .filter((item) => item.q > 0)
    .sort((a, b) => b.q - a.q || a.order - b.order);
  for (const language of languages) {
    let tag = language.tag;
    while (tag) {
      if (isAdminLocale(tag)) return tag;
      const separator = tag.lastIndexOf("-");
      tag = separator < 0 ? "" : tag.slice(0, separator);
    }
  }
  return "en";
}

export function adminLocaleTag(locale: AdminLocale): string {
  return getAdminLanguage(locale).localeTag;
}
