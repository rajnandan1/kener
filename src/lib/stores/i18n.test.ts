import { describe, it, expect } from "vitest";
import { getLocaleDirection } from "./i18n";

describe("getLocaleDirection", () => {
  it("returns rtl for Arabic and Persian", () => {
    expect(getLocaleDirection("ar")).toBe("rtl");
    expect(getLocaleDirection("fa")).toBe("rtl");
  });

  it("uses the language part of a regional code", () => {
    expect(getLocaleDirection("ar-EG")).toBe("rtl");
    expect(getLocaleDirection("pt-BR")).toBe("ltr");
  });

  it("returns ltr for left-to-right locales", () => {
    expect(getLocaleDirection("en")).toBe("ltr");
    expect(getLocaleDirection("zh-TW")).toBe("ltr");
  });
});
