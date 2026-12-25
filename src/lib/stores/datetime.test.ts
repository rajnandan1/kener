import { format } from "date-fns";
import { enUS } from "date-fns/locale";
import { describe, expect, it } from "vitest";
import { getDateFnsLocale, parseDateInput } from "./datetime";
import { availableLocalesList } from "./i18n";

describe("getDateFnsLocale", () => {
  const date = new Date(2026, 11, 25, 12);
  const english = format(date, "PPPP", { locale: enUS });
  const expectedCodes: Record<string, string> = {
    dk: "da",
    en: "en-US",
    fa: "fa-IR",
    "nb-NO": "nb",
    "zh-MO": "zh-HK",
  };

  it.each(availableLocalesList)("formats a full date for the $code public catalogue", ({ code }) => {
    const locale = getDateFnsLocale(code);
    expect(locale.code).toBe(expectedCodes[code] ?? code);
    const preview = format(date, "PPPP", { locale });
    if (code === "en") {
      expect(preview).toBe(english);
    } else {
      expect(preview).not.toBe(english);
    }
  });

  it("uses the base language for unknown regions and English for unknown languages", () => {
    expect(getDateFnsLocale("pl-PL").code).toBe("pl");
    expect(getDateFnsLocale("unknown")).toBe(enUS);
  });
});

describe("parseDateInput", () => {
  it("treats a naive DB audit-column string as UTC", () => {
    expect(parseDateInput("2026-08-20 04:02:00").toISOString()).toBe("2026-08-20T04:02:00.000Z");
  });

  it("accepts epoch seconds, epoch milliseconds, ISO strings, and Dates", () => {
    const iso = "2026-08-20T04:02:00.000Z";
    expect(parseDateInput(1787198520).toISOString()).toBe(iso);
    expect(parseDateInput(1787198520000).toISOString()).toBe(iso);
    expect(parseDateInput(iso).toISOString()).toBe(iso);
    expect(parseDateInput(new Date(iso)).toISOString()).toBe(iso);
  });
});
