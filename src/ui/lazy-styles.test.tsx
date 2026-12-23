import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * PLI-427: the bundle evaluates on every host page (the toolbar button is in
 * it), so loading it must not inject the page sheet or walk the host's rules.
 * The page sheet arrives with the page; the toolbar brings its own small one.
 */
vi.mock("./tickler.generated.css", () => ({ default: ".tickler-probe{color:red}" }));

const PAGE_SHEET = "#tickler-plugin-styles";
const TOOLBAR_SHEET = "#tickler-toolbar-styles";

describe("stylesheet loading", () => {
  it("does nothing to the document when the bundle is evaluated", async () => {
    document.head.innerHTML = "";
    await import("./index");
    expect(document.head.querySelectorAll("style")).toHaveLength(0);
  });

  it("styles the toolbar button without the page sheet", async () => {
    document.head.innerHTML = "";
    const { TicklerToolbarButton } = await import("./index");
    render(<TicklerToolbarButton context={{ companyPrefix: "ACME" }} />);
    expect(document.querySelector(TOOLBAR_SHEET)).not.toBeNull();
    expect(document.querySelector(PAGE_SHEET)).toBeNull();
    expect(screen.getByRole("link", { name: /Tickler/ })).toHaveAttribute("data-tickler-toolbar");
  });

  it("injects the page sheet before the page's first frame", async () => {
    document.head.innerHTML = "";
    const { TicklerPage } = await import("./index");
    render(<TicklerPage />);
    // Synchronously after the first commit — no effect tick or paint between.
    expect(document.querySelector(PAGE_SHEET)?.textContent).toBe(".tickler-probe{color:red}");
  });
});
