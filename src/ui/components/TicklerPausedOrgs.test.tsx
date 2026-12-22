import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Company } from "@paperclipai/shared";
import { TicklerPausedOrgs } from "./TicklerPausedOrgs";

const org = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, name: `Org ${id}`, issuePrefix: id.toUpperCase(), status: "paused", ...extra }) as unknown as Company;

describe("TicklerPausedOrgs", () => {
  it("renders nothing when no org is paused", () => {
    const { container } = render(<TicklerPausedOrgs companies={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("gives each paused org the chip for its reason", () => {
    const { container } = render(
      <TicklerPausedOrgs
        companies={[
          org("a", { pauseReason: "emergency_stop" }),
          org("b", { pauseReason: "budget" }),
          org("c", { pauseReason: "manual" }),
          org("d"),
          org("e", { pauseReason: "something_new" }),
        ]}
      />,
    );
    const chips = [...container.querySelectorAll("[data-paused-org]")].map((row) => [
      row.getAttribute("data-paused-org"),
      row.querySelector("[data-pause-chip]")?.textContent,
    ]);
    expect(chips).toEqual([
      ["a", "Stopped"],
      ["b", "Budget paused"],
      ["c", "Paused"],
      ["d", "Paused"],
      ["e", "Paused"],
    ]);
  });

  it("links each org to its dashboard", () => {
    render(<TicklerPausedOrgs companies={[org("acme", { pauseReason: "emergency_stop" })]} />);
    expect(screen.getByRole("link", { name: "Open Org acme" })).toHaveAttribute("href", "/ACME/dashboard");
  });

  it("shows why and since when an org was stopped, when Paperclip says", () => {
    const { container } = render(
      <TicklerPausedOrgs
        companies={[org("a", { pauseReason: "emergency_stop", stopReason: "Runaway spend", stoppedAt: "2026-12-22T10:00:00.000Z" })]}
      />,
    );
    const row = container.querySelector('[data-paused-org="a"]');
    expect(row?.textContent).toContain("Runaway spend");
    expect(row?.textContent).toContain("since");
  });

  it("shows no detail line when there is no stop reason or time", () => {
    const { container } = render(<TicklerPausedOrgs companies={[org("a", { stoppedAt: "not a date" })]} />);
    const row = container.querySelector('[data-paused-org="a"]');
    expect(row?.textContent).not.toContain("since");
    expect(row?.querySelectorAll("span[title]").length).toBe(1); // the chip only
  });
});
