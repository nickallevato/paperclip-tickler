import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { TOOLBAR_ALARM, TOOLBAR_CSS, ensureToolbarStyles } from "./toolbar-styles";

// Resolved from the project root (vitest's cwd) rather than import.meta.url,
// which the test transform rewrites.
const TICKLER_CSS = readFileSync(resolve(process.cwd(), "src/ui/tickler.css"), "utf8");

/** `--tickler-alarm` as declared in the first block opened by `selector`. */
function alarmIn(selector: string): string | undefined {
  const start = TICKLER_CSS.indexOf(`\n${selector} {`);
  if (start === -1) return undefined;
  const block = TICKLER_CSS.slice(start, TICKLER_CSS.indexOf("}", start));
  return /--tickler-alarm:\s*([^;]+);/.exec(block)?.[1].trim();
}

describe("toolbar styles", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
  });

  it("restates the alarm colour exactly as tickler.css defines it", () => {
    expect(alarmIn(":root")).toBe(TOOLBAR_ALARM.light);
    expect(alarmIn(".dark")).toBe(TOOLBAR_ALARM.dark);
  });

  it("injects one tag, however often it is asked", () => {
    ensureToolbarStyles();
    ensureToolbarStyles();
    const tags = document.querySelectorAll("#tickler-toolbar-styles");
    expect(tags).toHaveLength(1);
    expect(tags[0].textContent).toBe(TOOLBAR_CSS);
  });

  it("replaces a stale sheet left by an earlier bundle", () => {
    const old = document.createElement("style");
    old.id = "tickler-toolbar-styles";
    old.textContent = "[data-tickler-toolbar]{color:red}";
    document.head.appendChild(old);
    ensureToolbarStyles();
    expect(document.querySelectorAll("#tickler-toolbar-styles")).toHaveLength(1);
    expect(old.textContent).toBe(TOOLBAR_CSS);
  });

  it("only ever matches Tickler's own markup", () => {
    ensureToolbarStyles();
    const sheet = (document.getElementById("tickler-toolbar-styles") as HTMLStyleElement).sheet!;
    const selectors = Array.from(sheet.cssRules).flatMap((rule) =>
      rule instanceof CSSMediaRule
        ? Array.from(rule.cssRules).map((r) => (r as CSSStyleRule).selectorText)
        : [(rule as CSSStyleRule).selectorText],
    );
    expect(selectors.length).toBeGreaterThan(5);
    for (const selectorList of selectors) {
      for (const selector of selectorList.split(",")) {
        expect(selector, selector).toMatch(/\[data-tickler-[a-z-]+(="[a-z]+")?\](:[a-z-]+|>svg|\[data-[a-z]+\])?$/);
      }
    }
  });
});
