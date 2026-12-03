import { describe, it, expect } from "vitest";
import mdToHTML from "./marked";

describe("mdToHTML", () => {
  it("lets each paragraph take the direction of its own text", () => {
    const html = mdToHTML("We are investigating.\n\nنحقق في المشكلة.");
    expect(html).toBe('<p dir="auto">We are investigating.</p>\n<p dir="auto">نحقق في المشكلة.</p>\n');
  });
});
