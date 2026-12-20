import { describe, expect, it } from "vitest";
import type { Company } from "@paperclipai/shared";
import {
  handledCountLabel,
  handledHref,
  handledOutcomeLabel,
  handledOutcomeTone,
  handledSince,
  isHandledUnsupportedStatus,
  mergeHandled,
  readHandledOpen,
  TICKLER_HANDLED_WINDOW_MS,
  type TicklerDecisionHistoryItem,
} from "./handled";

const NOW = Date.UTC(2026, 11, 15, 12);
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const ME = "user-me";

const acme = { id: "c1", name: "Acme", issuePrefix: "ACM" } as never as Company;
const globex = { id: "c2", name: "Globex", issuePrefix: "GLO" } as never as Company;

function item(overrides: Partial<TicklerDecisionHistoryItem> = {}): TicklerDecisionHistoryItem {
  return {
    id: "issue_thread_interaction:s1",
    sourceKind: "issue_thread_interaction",
    sourceId: "s1",
    issueId: "i1",
    issueIdentifier: "ACM-12",
    issueTitle: "Ship the thing",
    title: "Which retention window?",
    outcome: "accepted",
    label: "Approved",
    action: { outcome: "approved", detail: null },
    resultOutcome: null,
    resolvedAt: ago(2),
    resolvedByUserId: ME,
    href: "/ACM/issues/ACM-12#interaction-s1",
    ...overrides,
  };
}

describe("handledSince", () => {
  it("is a strict ISO datetime one week back", () => {
    expect(handledSince(NOW)).toBe(new Date(NOW - TICKLER_HANDLED_WINDOW_MS).toISOString());
    expect(handledSince(NOW)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe("isHandledUnsupportedStatus", () => {
  it("hides the strip for a host without the route, without the filter, or without a board session", () => {
    for (const status of [400, 401, 403, 404]) expect(isHandledUnsupportedStatus(status)).toBe(true);
  });

  it("keeps retrying a host that is merely failing", () => {
    for (const status of [500, 502, 503, 429, undefined]) expect(isHandledUnsupportedStatus(status)).toBe(false);
  });
});

describe("handledOutcomeLabel", () => {
  it("uses the host's verb for what the person did", () => {
    expect(handledOutcomeLabel(item())).toBe("Approved");
    expect(handledOutcomeLabel(item({ action: { outcome: "answered", detail: null } }))).toBe("Answered");
    expect(handledOutcomeLabel(item({ action: { outcome: "changes_requested", detail: null } }))).toBe("Changes requested");
    expect(handledOutcomeLabel(item({ action: { outcome: "kept_paused", detail: null } }))).toBe("Kept paused");
  });

  it("adds the chosen option or verdict counts after a colon", () => {
    expect(handledOutcomeLabel(item({ action: { outcome: "decided", detail: "Partition by month" } }))).toBe(
      "Decided: Partition by month",
    );
  });

  it("falls back to the server's label for an action it does not know, or no action", () => {
    expect(handledOutcomeLabel(item({ action: { outcome: "teleported", detail: null }, label: "Recorded" }))).toBe("Recorded");
    expect(handledOutcomeLabel(item({ action: null, label: "Answers recorded" }))).toBe("Answers recorded");
    expect(handledOutcomeLabel(item({ action: null, resultOutcome: "withdrawn", label: "Withdrawn by user" }))).toBe("Withdrawn");
  });
});

describe("handledOutcomeTone", () => {
  it("tells forward from back from away", () => {
    expect(handledOutcomeTone(item())).toBe("forward");
    expect(handledOutcomeTone(item({ action: { outcome: "decided", detail: "x" } }))).toBe("forward");
    expect(handledOutcomeTone(item({ action: { outcome: "rejected", detail: null } }))).toBe("back");
    expect(handledOutcomeTone(item({ action: { outcome: "changes_requested", detail: null } }))).toBe("back");
    expect(handledOutcomeTone(item({ action: { outcome: "withdrawn", detail: null } }))).toBe("away");
    expect(handledOutcomeTone(item({ action: null, outcome: "cancelled" }))).toBe("away");
  });
});

describe("handledHref", () => {
  it("follows the host's prefixed href to the decision itself", () => {
    expect(handledHref(item(), acme)).toBe("/ACM/issues/ACM-12#interaction-s1");
  });

  it("rebuilds anything that is not a same-origin path", () => {
    expect(handledHref(item({ href: "https://evil.example/x" }), acme)).toBe("/ACM/issues/ACM-12");
    expect(handledHref(item({ href: "//evil.example/x" }), acme)).toBe("/ACM/issues/ACM-12");
    expect(
      handledHref(item({ href: "", sourceKind: "approval", sourceId: "ap-1", issueId: null, issueIdentifier: null }), acme),
    ).toBe("/ACM/approvals/ap-1");
  });
});

describe("mergeHandled", () => {
  it("keeps only what the signed-in person decided, newest first across orgs", () => {
    const handled = mergeHandled(
      [
        {
          company: acme,
          items: [
            item({ id: "a", resolvedAt: ago(5) }),
            // Handled *for* me by someone else: in scope=mine, not mine.
            item({ id: "b", resolvedAt: ago(1), resolvedByUserId: "user-riley" }),
            // Expired with nobody acting.
            item({ id: "c", resolvedAt: ago(3), resolvedByUserId: null, action: null }),
          ],
        },
        { company: globex, items: [item({ id: "d", resolvedAt: ago(2), issueIdentifier: "GLO-3" })] },
      ],
      ME,
      NOW,
    );
    expect(handled.rows.map((row) => row.item.id)).toEqual(["d", "a"]);
    expect(handled.rows[0]).toMatchObject({ company: globex, identifier: "GLO-3", title: "Ship the thing", outcome: "Approved" });
    expect(handled.truncated).toBe(false);
  });

  it("drops what has aged out of the week since the last fetch", () => {
    const handled = mergeHandled(
      [{ company: acme, items: [item({ id: "old", resolvedAt: ago(7 * 24 + 1) }), item({ id: "new" })] }],
      ME,
      NOW,
    );
    expect(handled.rows.map((row) => row.item.id)).toEqual(["new"]);
  });

  it("lists a decision once, even when overlapping pages carry it twice", () => {
    const handled = mergeHandled([{ company: acme, items: [item(), item()] }], ME, NOW);
    expect(handled.rows).toHaveLength(1);
  });

  it("names an approval with no task by its own title", () => {
    const handled = mergeHandled(
      [
        {
          company: acme,
          items: [item({ sourceKind: "approval", issueId: null, issueIdentifier: null, issueTitle: null, title: "Hire an engineer" })],
        },
      ],
      ME,
      NOW,
    );
    expect(handled.rows[0]).toMatchObject({ identifier: null, title: "Hire an engineer" });
  });

  it("is empty with nobody signed in, rather than listing everyone's", () => {
    expect(mergeHandled([{ company: acme, items: [item({ resolvedByUserId: null })] }], null, NOW).rows).toEqual([]);
  });

  it("says the count is a floor when an org hit the page cap", () => {
    const handled = mergeHandled([{ company: acme, items: [item()], truncated: true }], ME, NOW);
    expect(handled.truncated).toBe(true);
    expect(handledCountLabel(handled)).toBe("1+");
    expect(handledCountLabel(mergeHandled([{ company: acme, items: [item()] }], ME, NOW))).toBe("1");
  });
});

describe("readHandledOpen", () => {
  it("starts folded unless the reader opened it", () => {
    expect(readHandledOpen(null)).toBe(false);
    expect(readHandledOpen("garbage")).toBe(false);
    expect(readHandledOpen("true")).toBe(true);
  });
});
