import { describe, expect, it } from "vitest";
import type { Approval, AttentionFeed, AttentionItem } from "@paperclipai/shared";
import { approvalsForViewer, attentionAudience, isClaimable, isForViewer } from "./audience";
import { audienceGroups, deriveQueueItems, isQueueItemMine } from "./queue";
import { countToolbarToday } from "./toolbar-badge";
import { deriveActionable, deriveNeedsBreakdown } from "./tickler";

const ME = "user-me";
const THEM = "user-them";

type Audience = { kind: string; userId: string | null; reason?: string } | undefined;

const item = (id: string, audience: Audience, overrides: Record<string, unknown> = {}) =>
  ({
    id,
    sourceKind: "blocker_attention",
    severity: "medium",
    activityAt: new Date().toISOString(),
    dismissal: null,
    decideBy: null,
    snoozedUntil: null,
    subject: { kind: "issue", id: `s-${id}`, title: id, identifier: null, href: null },
    whyNow: id,
    detail: null,
    ...(audience ? { audience: { reason: "none", ...audience } } : {}),
    ...overrides,
  }) as unknown as AttentionItem;

const feed = (...items: AttentionItem[]) => ({ items }) as unknown as AttentionFeed;

const forMe = { kind: "user", userId: ME };
const forThem = { kind: "user", userId: THEM };
const pool = { kind: "pool", userId: null };
const company = { kind: "company", userId: null };

describe("attentionAudience", () => {
  it("files each item as the host's views do", () => {
    expect(attentionAudience(item("a", forMe), ME)).toBe("mine");
    expect(attentionAudience(item("b", forThem), ME)).toBe("other");
    expect(attentionAudience(item("c", pool), ME)).toBe("unassigned");
    expect(attentionAudience(item("d", company), ME)).toBe("company");
  });

  it("keeps every item yours on a host older than 1214, which sends no audience", () => {
    expect(attentionAudience(item("a", undefined), ME)).toBe("mine");
    expect(isForViewer(item("a", undefined), null)).toBe(true);
  });

  it("counts an item addressed to a person as yours until the session is read", () => {
    expect(attentionAudience(item("b", forThem), null)).toBe("mine");
  });

  it("keeps an audience kind it does not know in front of you", () => {
    expect(attentionAudience(item("e", { kind: "team", userId: null }), ME)).toBe("mine");
  });
});

describe("approvalsForViewer", () => {
  const approval = (id: string) => ({ id }) as Approval;
  const twin = (id: string, audience: Audience) =>
    item(`t-${id}`, audience, { sourceKind: "approval", subject: { kind: "approval", id } });

  it("keeps the approvals whose feed twin is yours, or that have no twin", () => {
    const kept = approvalsForViewer(
      [approval("mine"), approval("pooled"), approval("theirs"), approval("no-twin")],
      feed(twin("mine", forMe), twin("pooled", pool), twin("theirs", forThem)),
      ME,
    );
    expect(kept.map((entry) => entry.id)).toEqual(["mine", "no-twin"]);
  });
});

describe("isClaimable", () => {
  const question = (audience: Audience) => item("q", audience, { sourceKind: "issue_thread_interaction" });

  it("offers Claim on an ownerless thread request, in Unassigned or Company", () => {
    expect(isClaimable(question(pool))).toBe(true);
    expect(isClaimable(question(company))).toBe(true);
  });

  it("does not offer it once someone owns the request, or on a source with no addressee", () => {
    expect(isClaimable(question(forMe))).toBe(false);
    expect(isClaimable(question(undefined))).toBe(false);
    expect(isClaimable(item("b", pool))).toBe(false);
  });
});

describe("Need-you counts what is for you", () => {
  const mixed = feed(item("mine", forMe), item("theirs", forThem), item("pool", pool), item("company", company));

  it("leaves Unassigned, Company and other people's items out of the count, as the host badge does", () => {
    expect(deriveActionable({ approvals: [], attention: mixed, ceoOverdue: false, viewerId: ME }).count).toBe(1);
    expect(deriveNeedsBreakdown(mixed, ME).blocked).toBe(1);
  });

  it("still lets a critical Company alert make the company hot", () => {
    const hot = feed(item("company", company, { severity: "critical" }));
    const actionable = deriveActionable({ approvals: [], attention: hot, ceoOverdue: false, viewerId: ME });
    expect(actionable).toEqual({ count: 0, criticalOrHigh: true });
  });

  it("does not count an approval the feed files under someone else", () => {
    const approvals = [{ id: "ap-1" }, { id: "ap-2" }] as Approval[];
    const twins = feed(
      item("t1", forMe, { sourceKind: "approval", subject: { kind: "approval", id: "ap-1" } }),
      item("t2", pool, { sourceKind: "approval", subject: { kind: "approval", id: "ap-2" } }),
    );
    expect(deriveActionable({ approvals, attention: twins, ceoOverdue: false, viewerId: ME }).count).toBe(1);
  });

  it("counts the same as before on a host with no audiences", () => {
    const old = feed(item("a", undefined), item("b", undefined));
    expect(deriveActionable({ approvals: [], attention: old, ceoOverdue: false, viewerId: ME }).count).toBe(2);
  });

  it("keeps the toolbar's Today count to what is for you", () => {
    expect(countToolbarToday([mixed], Date.now(), ME).today).toBe(1);
  });
});

describe("the queue by audience", () => {
  const items = deriveQueueItems({
    companyId: "c1",
    approvals: [],
    attention: feed(
      item("mine", forMe),
      item("theirs", forThem),
      item("pool", pool, { sourceKind: "issue_thread_interaction" }),
      item("company", company),
    ),
    agents: [],
    routines: [],
    viewerId: ME,
    nowMs: Date.now(),
  });

  it("drops what is for somebody else and tags the rest", () => {
    expect(items.map((entry) => [entry.id, entry.audience])).toEqual([
      ["attention:mine", "mine"],
      ["attention:pool", "unassigned"],
      ["attention:company", "company"],
    ]);
    expect(items.filter(isQueueItemMine).map((entry) => entry.id)).toEqual(["attention:mine"]);
  });

  it("lists Unassigned before Company, folded, and omits an empty group", () => {
    const groups = audienceGroups(items.filter((entry) => !isQueueItemMine(entry)));
    expect(groups.map((group) => [group.label, group.folded, group.items.length])).toEqual([
      ["Unassigned", true, 1],
      ["Company", true, 1],
    ]);
    expect(audienceGroups(items.filter((entry) => entry.audience === "company")).map((group) => group.label)).toEqual([
      "Company",
    ]);
  });
});
