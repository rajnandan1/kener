import { describe, expect, it, vi } from "vitest";
import { readdirSync } from "node:fs";
import english from "./en.json";
import polish from "./pl.json";
import { adminLocaleTag, resolveAdminLocale, translateAdmin } from "./messages";
import { HEARTBEAT_SECRET_RULE, SQL_DB_TYPE_RULE } from "$lib/anywhere";
import { formatMonitorLog, formatAdminDate, formatAdminDuration, formatAdminRelative } from "./formatters";
import { getAlertText } from "$lib/alerts/alert-text";
import { adminLanguages, getAdminLanguage, isAdminLocale } from "./languages";

const tokens = (value: string) => [...value.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g)].map((match) => match[1]).sort();

describe("administrative language catalogues", () => {
  it("has the same complete set of nonempty Polish and English messages", () => {
    expect(Object.keys(polish).sort()).toEqual(Object.keys(english).sort());
    for (const [key, value] of Object.entries(polish)) {
      expect(value.trim(), key).not.toBe("");
      expect(value, key).not.toMatch(/TODO|TRANSLATE_ME|\[untranslated\]/);
      expect(tokens(value), key).toEqual(tokens(english[key as keyof typeof english]));
    }
  });
  it("uses reviewed Polish terminology instead of literal machine translations", () => {
    expect(translateAdmin("pl", "Save")).toBe("Zapisz");
    expect(translateAdmin("pl", "Latency")).toBe("Opóźnienie");
    expect(translateAdmin("pl", "Uptime")).toBe("Dostępność");
    expect(translateAdmin("pl", "Triggers")).toBe("Kanały powiadomień");
  });
  it("provides Czech interface terminology while preserving values and diagnostics", () => {
    expect(translateAdmin("cs", "Save")).toBe("Uložit");
    expect(translateAdmin("cs", "Latency")).toBe("Odezva");
    expect(translateAdmin("cs", "Uptime")).toBe("Dostupnost");
    const name = "<script>$&</script>";
    expect(translateAdmin("cs", "Welcome, {name}!", { name })).toContain(name);
    const diagnostic = "bad  value\nat line 2";
    expect(translateAdmin("cs", `Eval error: ${diagnostic}`)).toBe(`Chyba vyhodnocení: ${diagnostic}`);
    expect(translateAdmin("cs", "External diagnostic 721")).toBe("External diagnostic 721");
  });
  it("keeps fallback English and independent calls intact", () => {
    expect(translateAdmin("pl", "  Save \n")).toBe("Zapisz");
    expect(translateAdmin("en", "Save")).toBe("Save");
    expect(translateAdmin("pl", "constructor")).toBe("constructor");
    expect(translateAdmin("pl", "__proto__")).toBe("__proto__");
    expect(translateAdmin("pl", "External diagnostic 721")).toBe("External diagnostic 721");
    expect(translateAdmin("en", "Save")).toBe("Save");
  });
  it.each(["pl", "cs"] as const)(
    "keeps unlisted diagnostics intact in %s, even when they resemble UI templates",
    (locale) => {
      for (const diagnostic of [
        "In progress",
        "Value must be a number",
        "Host lookup failed",
        "Host error: connection is down",
        "Server is now offline",
        "Welcome, anonymous!",
        "  In progress\n  at line 2  ",
        "HTTP   request failed",
      ]) {
        expect(translateAdmin(locale, diagnostic)).toBe(diagnostic);
      }
    },
  );
  it("still localizes explicit UI templates and treats their values as literal text", () => {
    expect(translateAdmin("pl", "Host {value1}", { value1: 2 })).toBe("Host 2");
    expect(translateAdmin("cs", "Value {value1}", { value1: 3 })).toBe("Hodnota 3");
    expect(translateAdmin("pl", "{name} is now {stateLabel}", { name: "In progress", stateLabel: "offline" })).toBe(
      "In progress ma teraz stan: offline",
    );
  });
  it("interpolates values as literal text, retaining dollar signs and markup", () => {
    expect(translateAdmin("pl", "Welcome, {name}!", { name: "<script>$&</script>" })).toBe(
      "Witaj, <script>$&</script>!",
    );
    expect(translateAdmin("pl", "replaced $ matches")).toBe("liczba zamian: $");
  });
  it("localizes existing dynamic server messages at their display boundary", () => {
    expect(translateAdmin("pl", "A user with email admin@example.test already exists")).toBe(
      "Użytkownik o adresie e-mail admin@example.test już istnieje",
    );
    expect(translateAdmin("pl", "Incident with id 123 not found")).toBe(
      "Nie znaleziono incydentu o identyfikatorze 123",
    );
    expect(translateAdmin("pl", "timezone 'Invalid/Zone' is not a known IANA time zone")).toBe(
      "Strefa czasowa „Invalid/Zone” nie jest znaną strefą IANA",
    );
  });
  it("localizes known diagnostic messages without changing machine values", () => {
    expect(translateAdmin("cs", "Host example.test:443 is DOWN")).toBe("Hostitel example.test:443 má stav DOWN");
    expect(translateAdmin("pl", "No heartbeat received yet")).toBe("Nie odebrano jeszcze sygnału aktywności");
    expect(translateAdmin("pl", "Container is exited with exit code 0")).toBe("Stan kontenera: exited; kod wyjścia: 0");
    expect(translateAdmin("pl", "No heartbeat received in the last 5 minutes")).toBe(
      "Nie odebrano sygnału aktywności w ostatnich 5 min",
    );
    expect(
      translateAdmin("pl", "SSL certificate for example.test expired at 2026-11-01T00:00:00Z. Issued by CN=Example CA"),
    ).toBe("Certyfikat SSL dla example.test wygasł: 2026-11-01T00:00:00Z. Wystawca: CN=Example CA");
    expect(translateAdmin("pl", "tcpEval did not return status or latency.")).toBe(
      "tcpEval nie zwrócił statusu lub opóźnienia.",
    );
  });
  it.each(["pl", "cs"] as const)(
    "translates management API errors in %s without changing parameter names",
    (locale) => {
      for (const message of [
        "User not logged in",
        "Monitor alert config not found",
        "API key not found",
        "subscriberId and method are required",
      ]) {
        expect(translateAdmin(locale, message)).not.toBe(message);
        expect(translateAdmin("en", message)).toBe(message);
      }
      const validation = translateAdmin(locale, "subscriberId and method are required");
      expect(validation).toContain("subscriberId");
      expect(validation).toContain("method");
    },
  );
  it.each(["pl", "cs"] as const)("recognizes only Kener DNS and host diagnostics in %s", (locale) => {
    for (const message of [
      "No customer account records returned for alice",
      "No DNS NOT_A_RECORD records returned for example.test",
      "No HTTP A response found for api.test",
      "SQL query failed for example.test (A): timeout",
      "DNS query failed for example.test (unknown): timeout",
      "DNS TXT mismatch for two hosts. Missing: data",
      "File checksum mismatch for invoice. Got: 42",
      "Application readiness check did not return a definitive result for alice",
      "Host lookup service is unreachable.",
      "Host api.example.org:443 is ready for maintenance",
      "Host a.test:443 is timeout; Host b.test:80 is pending",
      "Host a.test is unreachable.; Host b.test:80 is error",
    ]) {
      expect(translateAdmin(locale, message), message).toBe(message);
    }
    for (const message of [
      "No DNS A records returned for example.test",
      "No DNS-over-TLS AAAA response found for example.test",
      "DNS-over-TLS query failed for example.test (MX): refused",
      "DNS TXT mismatch for example.test. Missing: value; $&",
      "DNS CNAME mismatch for example.test. Got: host",
      "DNS NS check did not return a definitive result for example.test",
    ]) {
      expect(translateAdmin(locale, message), message).not.toBe(message);
      expect(translateAdmin(locale, message)).toContain("example.test");
      expect(translateAdmin("en", message)).toBe(message);
    }
  });
  it.each(["pl", "cs"] as const)(
    "preserves network diagnostics while translating the %s evaluation suffix",
    (locale) => {
      const details = "bad JSON | Eval error: value  12; $&";
      for (const request of [
        "getaddrinfo ENOTFOUND demo.example",
        "connect ECONNREFUSED 127.0.0.1:8080",
        "read ECONNRESET",
        "socket hang up",
      ]) {
        const message = request + " | Eval error: " + details;
        expect(translateAdmin(locale, message)).toBe(
          request + " | " + translateAdmin(locale, "Eval error: {value0}", { value0: details }),
        );
        expect(translateAdmin("en", message)).toBe(message);
        expect(translateAdmin(locale, request + " | Eval unknown")).toBe(request + " | Eval unknown");
      }
      const latency = "| Eval 'latency' must be a number. Using measured latency instead";
      const prefix = "getaddrinfo EAI_AGAIN example.test ";
      expect(translateAdmin(locale, prefix + latency)).toBe(prefix + translateAdmin(locale, latency));
    },
  );
  it.each(["pl", "cs"] as const)("translates each failed host in a %s ping or TCP check", (locale) => {
    for (const failures of [
      ["Host alpha.test is unreachable.", "Host 2001:db8::1 is unreachable."],
      ["Host alpha.test:443 is timeout", "Host 2001:db8::2:80 is error"],
    ]) {
      const joined = failures.join("; ");
      const translated = failures.map((failure) => translateAdmin(locale, failure));
      expect(translated[0]).not.toBe(failures[0]);
      expect(translated[1]).not.toBe(failures[1]);
      expect(translateAdmin(locale, joined)).toBe(translated.join("; "));
      expect(translateAdmin("en", joined)).toBe(joined);
    }
  });
  it.each(["pl", "cs"] as const)("localizes the request and evaluation parts of a %s API diagnostic", (locale) => {
    const details = "bad  value | Eval error: raw; $&\n  line 2";
    const timeout = translateAdmin(locale, "Request timed out");
    const evaluation = translateAdmin(locale, "Eval error: {value0}", { value0: details });
    const combined = "Request timed out | Eval error: " + details;
    expect(translateAdmin(locale, combined)).toBe(timeout + " | " + evaluation);
    expect(translateAdmin("en", combined)).toBe(combined);
    const missing = "Eval must return an object with 'status' and 'latency' fields, got no response";
    expect(translateAdmin(locale, " | " + missing)).toBe(translateAdmin(locale, missing));
    const invalid = "Eval returned invalid 'status' value \"custom\". Must be one of: UP, DOWN";
    expect(translateAdmin(locale, "Request failed with status code 503 | " + invalid)).toBe(
      "Request failed with status code 503 | " + translateAdmin(locale, invalid),
    );
    const latency = "| Eval 'latency' must be a number. Using measured latency instead";
    expect(translateAdmin(locale, "Request timed out " + latency)).toBe(
      timeout + " " + translateAdmin(locale, latency),
    );
  });
  it.each(["pl", "cs"] as const)("does not split unrelated %s logs or translate opaque values", (locale) => {
    for (const raw of [
      "Host alpha.test:443 is error; Save",
      "Host lookup failed; Host beta.test is unreachable.",
      "Save | Delete",
      "Request timed out | Eval custom value",
      "External log | Eval error: retained",
    ]) {
      expect(translateAdmin(locale, raw)).toBe(raw);
    }
    const original = "Host a.test is unreachable.; Host b.test is unreachable.";
    expect(translateAdmin(locale, "Eval error: " + original)).toBe(
      translateAdmin(locale, "Eval error: {value0}", { value0: original }),
    );
  });
  it.each(["pl", "cs"] as const)("preserves permission IDs in %s access errors", (locale) => {
    const ids = "settings.write, advanced.write";
    for (const prefix of ["You cannot clone this role", "You do not have permission to perform this action"]) {
      const raw = prefix + ". Missing permissions: " + ids;
      const translated = translateAdmin(locale, raw);
      expect(translated).not.toBe(raw);
      expect(translated.endsWith(ids)).toBe(true);
    }
  });
  it("preserves spaces and line breaks in expanded and explicit diagnostics", () => {
    const diagnostic = "bad  value\nat line 2\n  with indentation";
    expect(translateAdmin("pl", `Eval error: ${diagnostic}`)).toBe(`Błąd skryptu oceny: ${diagnostic}`);
    expect(translateAdmin("pl", "Eval error: {value0}", { value0: diagnostic })).toBe(
      `Błąd skryptu oceny: ${diagnostic}`,
    );
    expect(translateAdmin("en", `Eval error: ${diagnostic}`)).toBe(`Eval error: ${diagnostic}`);
  });
  it.each(["pl", "cs"] as const)("limits diagnostic matching without truncating %s monitor logs", (locale) => {
    const t = (text: string) => translateAdmin(locale, text);
    const prefix = "Eval error: ";
    const atLimit = prefix.padEnd(2048, "x");
    const oversized = atLimit + "y";
    const detail = oversized.repeat(2);
    const translatedPrefix = translateAdmin(locale, "Eval error: {value0}", { value0: "" });
    expect(translatedPrefix).not.toBe(prefix);
    expect(t(atLimit)).toBe(translatedPrefix + atLimit.slice(prefix.length));
    expect(t(oversized)).toBe(oversized);
    expect(formatMonitorLog(oversized, t)).toBe(oversized);
    const compound = "Request timed out | " + atLimit;
    expect(t(compound)).toBe(compound);
    expect(translateAdmin("en", compound)).toBe(compound);
    expect(translateAdmin(locale, "Eval error: {value0}", { value0: detail })).toBe(translatedPrefix + detail);
  });
  it.each(["pl", "cs"] as const)("matches only numeric fields in %s latency alert descriptions", (locale) => {
    const description = (value: string | number) =>
      getAlertText({
        kind: "description",
        alert_for: "LATENCY",
        alert_value: value,
        failure_threshold: 3,
        success_threshold: 2,
      });
    for (const value of ["", 250, 1.5, 1e-7]) {
      const source = description(value);
      const translated = translateAdmin(locale, source);
      expect(translated).not.toBe(source);
      expect(translated.match(/\d+(?:\.\d+)?(?:e-\d+)?/g)).toEqual([String(value), "3", "2"].filter(Boolean));
      expect(translateAdmin("en", source)).toBe(source);
    }
    const unrelated = description("external");
    expect(translateAdmin(locale, unrelated)).toBe(unrelated);
  });
  it.each(["pl", "cs"] as const)("formats padded numeric thresholds without altering %s alert data", (locale) => {
    for (const alert_for of ["LATENCY", "UPTIME"]) {
      const description = (alert_value: string) =>
        getAlertText({ kind: "description", alert_for, alert_value, failure_threshold: 3, success_threshold: 2 });
      const expected = translateAdmin(locale, description("25.5"));
      expect(expected).not.toBe(description("25.5"));
      for (const padded of [" 25.5 ", "\t25.5\t", "25.5\u00a0"]) {
        const source = description(padded);
        expect(translateAdmin(locale, source)).toBe(expected);
        expect(translateAdmin("en", source)).toBe(source);
      }
      const invalid = description("25.5 external");
      expect(translateAdmin(locale, invalid)).toBe(invalid);
    }
  });
  it("preserves missing interpolation tokens for diagnosis instead of hiding data", () => {
    expect(translateAdmin("pl", "Welcome, {name}!")).toContain("{name}");
  });
  it.each(["pl", "cs"] as const)("preserves field paths and database identifiers in %s diagnostics", (locale) => {
    const fields = "client_secret, headers.X-Example";
    const source = `Send these values again: ${fields}. A masked value is kept only while its destination stays as saved.`;
    expect(translateAdmin(locale, source)).not.toBe(source);
    expect(translateAdmin(locale, source)).toContain(fields);
    expect(translateAdmin(locale, "Send these values again: my text.")).toBe("Send these values again: my text.");
    expect(translateAdmin(locale, "{dbType} (not supported)", { dbType: "mssql" })).toContain("mssql");
    const uptime = getAlertText({
      kind: "description",
      alert_for: "UPTIME",
      alert_value: 99.5,
      failure_threshold: 12,
      success_threshold: 7,
    });
    const result = translateAdmin(locale, uptime);
    expect(result).not.toBe(uptime);
    expect(result.match(/\d+(?:[.,]\d+)?%?/g)).toEqual(["12", "99.5%", "12", "7", "99.5%"]);
    const tiny = getAlertText({
      kind: "description",
      alert_for: "UPTIME",
      alert_value: 1e-7,
      failure_threshold: 3,
      success_threshold: 2,
    });
    expect(translateAdmin(locale, tiny)).not.toBe(tiny);
    expect(translateAdmin(locale, tiny)).toContain("1e-7%");
    const inconsistent = uptime.replace("99.5%", "90%");
    expect(translateAdmin(locale, inconsistent)).toBe(inconsistent);
  });
  it.each(["pl", "cs", "en"] as const)("checks the full %s log length before translating monitor notes", (locale) => {
    const t = vi.fn((text: string, values?: Record<string, string | number>) => translateAdmin(locale, text, values));
    const held = "Status held during grace period";
    const confirmed = "Down confirmed after 3 consecutive checks";
    const translated = t("{severity} confirmed after {count} consecutive checks", { severity: t("Down"), count: 3 });
    for (const [note, expected] of [
      [held, t(held)],
      [confirmed, translated],
      [held + " | " + confirmed, t(held) + " | " + translated],
    ]) {
      const suffix = " | " + note;
      const prefix = "Eval error: remote  log 🛑\n".padEnd(2048 - suffix.length, "x");
      const atLimit = prefix + suffix;
      expect(formatMonitorLog(atLimit, t)).toBe(t(prefix) + " | " + expected);
      t.mockClear();
      const oversized = prefix + "x" + suffix;
      expect(formatMonitorLog(oversized, t)).toBe(oversized);
      expect(t).not.toHaveBeenCalled();
    }
  });
  it.each(["pl", "cs"] as const)("translates monitor rules and only the known log suffixes in %s", (locale) => {
    const t = (text: string, data?: Record<string, string | number>) => translateAdmin(locale, text, data);
    expect(t(SQL_DB_TYPE_RULE)).not.toBe(SQL_DB_TYPE_RULE);
    expect(t(HEARTBEAT_SECRET_RULE)).not.toBe(HEARTBEAT_SECRET_RULE);
    expect(t("Heartbeat secret breaks the rule. " + HEARTBEAT_SECRET_RULE)).toContain(t(HEARTBEAT_SECRET_RULE));
    const prefix = "remote | custom  diagnostic";
    const suffix = "Status held during grace period";
    expect(t(suffix)).not.toBe(suffix);
    for (const severity of ["Down", "Degraded"]) {
      const note = severity + " confirmed after 3 consecutive checks";
      const translated = formatMonitorLog(note, t);
      expect(translated).not.toBe(note);
      expect(translated).toContain(t(severity));
      expect(translated).toContain("3");
      expect(formatMonitorLog(prefix + " | " + suffix + " | " + note, t)).toBe(
        prefix + " | " + t(suffix) + " | " + translated,
      );
      expect(formatMonitorLog(note + " | external", t)).toBe(note + " | external");
    }
  });
  it.each(["DOWN", "DEGRADED", "UP"])("uses the panel label for %s in generated status conditions", (status) => {
    const source = getAlertText({
      kind: "description",
      alert_for: "STATUS",
      alert_value: status,
      failure_threshold: 3,
      success_threshold: 2,
    });
    expect(translateAdmin("en", source)).toBe(source);
    for (const locale of ["pl", "cs"] as const) {
      const label = translateAdmin(locale, status);
      const result = translateAdmin(locale, source);
      expect(label).not.toBe(status);
      expect(result).toContain(label);
      expect(result).not.toContain(status);
      expect(result.match(/\d+/g)).toEqual(["3", "2"]);
    }
  });
  it("keeps unrelated status text and diagnostic values intact", () => {
    const unknown = getAlertText({ kind: "description", alert_for: "STATUS", alert_value: "Save" });
    for (const locale of ["pl", "cs"] as const) {
      expect(translateAdmin(locale, unknown)).toBe(unknown);
      expect(translateAdmin(locale, "Host example.test:443 is DOWN")).toContain("DOWN");
    }
  });
  it("localizes real numeric alert descriptions without changing technical conditions", () => {
    for (const type of ["LATENCY", "UPTIME"]) {
      const source = getAlertText({
        kind: "description",
        alert_for: type,
        alert_value: 15,
        failure_threshold: 3,
        success_threshold: 2,
      });
      const result = translateAdmin("pl", source);
      expect(result).toContain("Warunek alertu:");
      expect(result).toContain("3");
      expect(result).toContain("2");
      expect(translateAdmin("en", source)).toBe(source);
    }
  });
});

describe("administrative locale resolution", () => {
  it("prefers an explicit panel cookie over the public/browser language", () => {
    expect(resolveAdminLocale("pl", "en-US,en;q=0.9")).toBe("pl");
    expect(resolveAdminLocale("en", "pl-PL,pl;q=0.9")).toBe("en");
  });
  it("ignores optional whitespace before language weights without changing priority", () => {
    expect(resolveAdminLocale(undefined, "pl ;q=0.9,cs;q=0.6")).toBe("pl");
    expect(resolveAdminLocale(undefined, "CS\t; q=0.9,pl;q=0.6")).toBe("cs");
    expect(resolveAdminLocale(undefined, "pl ;q=0,cs;q=0.6")).toBe("cs");
    expect(resolveAdminLocale("en", "pl ;q=0.9,cs;q=0.6")).toBe("en");
  });
  it("handles language regions, ordering and quality weights", () => {
    expect(resolveAdminLocale(undefined, "en-US;q=0.4,pl-PL;q=0.9")).toBe("pl");
    expect(resolveAdminLocale(undefined, "qaa-DE,en-GB;q=0.8,pl;q=0.3")).toBe("en");
    expect(resolveAdminLocale(undefined, "en;q=0,pl;q=0.1")).toBe("pl");
    expect(resolveAdminLocale(undefined, "en;q=invalid,pl;q=0.5")).toBe("pl");
  });
  it("resolves Czech cookies and weighted browser preferences independently", () => {
    expect(resolveAdminLocale("cs", "pl-PL,en;q=0.9")).toBe("cs");
    expect(resolveAdminLocale(undefined, "en-US;q=0.4,cs-CZ;q=0.9,pl;q=0.7")).toBe("cs");
    expect(resolveAdminLocale("en", "cs-CZ")).toBe("en");
    expect(resolveAdminLocale(undefined, "cs;q=0,en;q=0.9")).toBe("en");
    expect(adminLocaleTag("cs")).toBe("cs-CZ");
  });
  it("skips an unsupported language before each registered browser preference", () => {
    for (const { code, localeTag } of adminLanguages) {
      expect(resolveAdminLocale(undefined, `qaa,${localeTag};q=0.9,en;q=0.1`)).toBe(code);
    }
  });
  it("rejects unsupported preferences and falls back to English", () => {
    expect(resolveAdminLocale("../en", null)).toBe("en");
    expect(resolveAdminLocale(undefined, "qaa,qab")).toBe("en");
    expect(resolveAdminLocale(undefined, undefined)).toBe("en");
    expect(resolveAdminLocale(undefined, "pl;q=0,qab;q=1")).toBe("en");
    expect(adminLocaleTag("en")).toBe("en-GB");
    expect(adminLocaleTag("pl")).toBe("pl-PL");
  });
});

describe("display-only dates and durations", () => {
  it("formats Polish durations, including invalid values", () => {
    expect(formatAdminDuration(65, "pl")).toContain("min");
    expect(formatAdminDuration(3660, "pl")).toContain("godz.");
    expect(formatAdminDuration(-1, "pl")).toBe("—");
    expect(formatAdminDuration(Number.NaN, "pl")).toBe("—");
  });
  it("uses a selected display timezone without modifying source timestamps", () => {
    const value = new Date("2026-11-15T12:00:00Z");
    const stamp = value.getTime();
    expect(formatAdminDate(value, "pl", "Europe/Warsaw")).toContain("13:00");
    expect(value.getTime()).toBe(stamp);
  });
  it("uses grammatically independent countdown labels for Polish and Czech maintenance", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
      const start = new Date("2026-11-15T12:01:00Z");
      const polishDistance = formatAdminRelative(start, "pl");
      const czechDistance = formatAdminRelative(start, "cs");
      expect(translateAdmin("pl", "In {distance}", { distance: polishDistance })).toBe("Do rozpoczęcia: minuta");
      expect(translateAdmin("pl", "Upcoming • starts in {distance}", { distance: polishDistance })).toBe(
        "Nadchodzące • do rozpoczęcia: minuta",
      );
      expect(translateAdmin("cs", "In {distance}", { distance: czechDistance })).toBe("Čas do začátku: 1 minuta");
      expect(translateAdmin("cs", "Upcoming • starts in {distance}", { distance: czechDistance })).toBe(
        "Nadcházející • čas do začátku: 1 minuta",
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it("uses Polish and English relative units independently", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
      expect(formatAdminRelative(new Date("2026-11-15T11:57:00Z"), "pl")).toBe("3 minuty");
      expect(formatAdminRelative(new Date("2026-11-15T11:57:00Z"), "en")).toBe("3 minutes");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("registered panel languages", () => {
  it("registers every catalogue with a native label and matching complete messages", () => {
    const files = readdirSync(new URL(".", import.meta.url))
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -5))
      .sort();
    expect(adminLanguages.map((language) => language.code).sort()).toEqual(files);
    for (const language of adminLanguages) {
      expect(language.label.trim()).not.toBe("");
      expect(Intl.getCanonicalLocales(language.localeTag)).toHaveLength(1);
      expect(Object.keys(language.messages).sort()).toEqual(Object.keys(english).sort());
      for (const [key, value] of Object.entries(language.messages)) {
        expect(value.trim(), `${language.code}: ${key}`).not.toBe("");
        expect(tokens(value)).toEqual(tokens(key));
      }
    }
  });
  it("uses each registration for resolution, translations and formatting", () => {
    for (const language of adminLanguages) {
      expect(isAdminLocale(language.code)).toBe(true);
      expect(resolveAdminLocale(language.code, null)).toBe(language.code);
      expect(resolveAdminLocale(undefined, language.localeTag)).toBe(language.code);
      expect(adminLocaleTag(language.code)).toBe(language.localeTag);
      expect(getAdminLanguage(language.code).dateLocale).toBe(language.dateLocale);
      expect(translateAdmin(language.code, "Save")).toBe(language.messages.Save);
    }
    expect(isAdminLocale("constructor")).toBe(false);
    expect(isAdminLocale("__proto__")).toBe(false);
    expect(isAdminLocale("../en")).toBe(false);
  });
});
