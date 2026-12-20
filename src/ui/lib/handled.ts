/**
 * "Handled this week" (PLI-404): the decisions the signed-in person made in the
 * last seven days, across every org on the board.
 *
 * The source is Paperclip's decision history, `GET /companies/:id/attention/history`
 * (v2026.1214.0+), asked with `scope=mine` and `since` a week back. `mine` is
 * "handled by me *or for me*" — it also returns what someone else answered on
 * your behalf and the cards whose audience was you, expired ones included — so
 * the rows are narrowed here to the ones whose `resolvedByUserId` is you.
 *
 * The attention feed's `receipts` (`view=mine`) look like the same thing and are
 * not: a receipt is written only when the person who acted is *not* the card's
 * person, so your own decisions never produce one.
 *
 * The response is typed here rather than imported from `@paperclipai/shared`,
 * because CI type-checks against a Paperclip older than the route. Only the
 * fields Tickler reads are declared; the wire carries more.
 */
import type { Company } from "@paperclipai/shared";

/** One row of the host's `DecisionHistoryPage`, narrowed to what Tickler reads. */
export interface TicklerDecisionHistoryItem {
  /** `<sourceKind>:<sourceId>`, unique within the company. */
  id: string;
  sourceKind: string;
  sourceId: string;
  issueId: string | null;
  issueIdentifier: string | null;
  issueTitle: string | null;
  title: string;
  /** The stored status: `accepted`, `answered`, `approved`, `decided`, … */
  outcome: string;
  /** The host's own wording of the outcome, used when there is no `action`. */
  label: string;
  /** What the person did, in the receipt's verb (`answered`, `approved`, …), and its detail. */
  action?: { outcome: string; detail: string | null } | null;
  resultOutcome?: string | null;
  resolvedAt: string;
  resolvedByUserId: string | null;
  /** Already company-prefixed: the task thread at the decision, or the approval page. */
  href: string;
}

export interface TicklerDecisionHistoryPage {
  items: TicklerDecisionHistoryItem[];
  nextCursor: string | null;
}

/** The week the strip covers. */
export const TICKLER_HANDLED_WINDOW_MS = 7 * 86_400_000;

/** The server's page cap. */
export const TICKLER_HANDLED_PAGE_LIMIT = 100;

/**
 * Pages asked for per org before the strip stops and says "+". Five hundred
 * rows of "mine" in a week is far past what one person decides; the cap is a
 * bound on a runaway loop, not a number anyone is expected to reach.
 */
export const TICKLER_HANDLED_MAX_PAGES = 5;

/** Fold state, per browser. */
export const TICKLER_HANDLED_OPEN_STORAGE_KEY = "tickler.handledOpen";

/** The `since` the strip asks for: a week before `nowMs`, as the strict ISO datetime the route takes. */
export function handledSince(nowMs: number): string {
  return new Date(nowMs - TICKLER_HANDLED_WINDOW_MS).toISOString();
}

/**
 * Statuses that mean "this host has no such route, or not one that takes these
 * filters", which hide the strip without a word. 404 is a host older than
 * v2026.1214.0; 400 is one with the route but not the `scope` filter (its
 * query schema is strict); 401/403 is a session that is not a board user.
 */
export function isHandledUnsupportedStatus(status: number | undefined): boolean {
  return status === 400 || status === 401 || status === 403 || status === 404;
}

/**
 * The host's verbs (`ATTENTION_RECEIPT_OUTCOME_TEXT` in Paperclip's
 * `attention-audience.ts`), so a row here reads like the same row on the
 * host's Decisions page: "Approved", "Changes requested", "Kept paused".
 */
const OUTCOME_TEXT: Record<string, string> = {
  answered: "Answered",
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
  revision_requested: "Revision requested",
  decided: "Decided",
  withdrawn: "Withdrawn",
  skipped: "Skipped",
  transferred: "Transferred",
  kept_paused: "Kept paused",
  limit_raised: "Limit raised",
};

/**
 * The outcome as the host words it: the action's verb, with the chosen option
 * or verdict counts after a colon ("Decided: Partition by month"), else the
 * server's label. Mirrors `decisionHistoryHeadline` without the "by @you".
 */
export function handledOutcomeLabel(item: TicklerDecisionHistoryItem): string {
  const verb = item.action ? OUTCOME_TEXT[item.action.outcome] : undefined;
  if (verb) return item.action?.detail ? `${verb}: ${item.action.detail}` : verb;
  if (item.resultOutcome === "withdrawn") return "Withdrawn";
  return item.label;
}

/** Tone of the outcome mark: something went forward, back, or away. */
export type TicklerHandledTone = "forward" | "back" | "away";

export function handledOutcomeTone(item: TicklerDecisionHistoryItem): TicklerHandledTone {
  const outcome = item.action?.outcome ?? item.resultOutcome ?? item.outcome;
  if (outcome === "rejected" || outcome === "changes_requested" || outcome === "revision_requested" || outcome === "kept_paused") {
    return "back";
  }
  if (outcome === "withdrawn" || outcome === "skipped" || outcome === "transferred" || outcome === "cancelled") return "away";
  return "forward";
}

/**
 * Where a row links. The host's `href` is already company-prefixed and lands on
 * the decision itself; anything that is not a same-origin absolute path is
 * rebuilt from the task or approval rather than followed.
 */
export function handledHref(item: TicklerDecisionHistoryItem, company: Pick<Company, "issuePrefix">): string {
  if (item.href.startsWith("/") && !item.href.startsWith("//")) return item.href;
  const prefix = encodeURIComponent(company.issuePrefix);
  if (item.sourceKind === "approval" && !item.issueId) return `/${prefix}/approvals/${encodeURIComponent(item.sourceId)}`;
  return `/${prefix}/issues/${encodeURIComponent(item.issueIdentifier ?? item.issueId ?? "")}`;
}

export interface TicklerHandledRow {
  /** Unique across orgs. */
  key: string;
  company: Company;
  item: TicklerDecisionHistoryItem;
  identifier: string | null;
  title: string;
  outcome: string;
  tone: TicklerHandledTone;
  href: string;
  atMs: number;
}

export interface TicklerHandled {
  rows: TicklerHandledRow[];
  /** Some org stopped at the page cap, so the count is a floor. */
  truncated: boolean;
}

export interface TicklerHandledEntry {
  company: Company;
  items: readonly TicklerDecisionHistoryItem[];
  truncated?: boolean;
}

/**
 * Every org's history as one list, newest first: only what `userId` decided,
 * only inside the week, each decision once.
 *
 * The week is re-checked here because the history is fetched on a slow poll
 * and the page outlives it — a row decided eight days ago at the last fetch
 * would otherwise sit in "this week" until the next one.
 */
export function mergeHandled(
  entries: readonly TicklerHandledEntry[],
  userId: string | null,
  nowMs: number,
): TicklerHandled {
  if (!userId) return { rows: [], truncated: false };
  const sinceMs = nowMs - TICKLER_HANDLED_WINDOW_MS;
  const rows: TicklerHandledRow[] = [];
  const seen = new Set<string>();
  let truncated = false;
  for (const { company, items, truncated: cut } of entries) {
    if (cut) truncated = true;
    for (const item of items) {
      if (item.resolvedByUserId !== userId) continue;
      const atMs = Date.parse(item.resolvedAt);
      if (!Number.isFinite(atMs) || atMs < sinceMs) continue;
      const key = `${company.id}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const identifier = item.issueIdentifier;
      rows.push({
        key,
        company,
        item,
        identifier,
        // An approval with no task names itself; a task decision reads as its task.
        title: (item.issueId ? item.issueTitle : null) ?? item.title,
        outcome: handledOutcomeLabel(item),
        tone: handledOutcomeTone(item),
        href: handledHref(item, company),
        atMs,
      });
    }
  }
  rows.sort((a, b) => b.atMs - a.atMs || a.key.localeCompare(b.key));
  return { rows, truncated };
}

/** "12", or "500+" when an org hit the page cap. */
export function handledCountLabel(handled: TicklerHandled): string {
  return `${handled.rows.length}${handled.truncated ? "+" : ""}`;
}

export function readHandledOpen(raw: string | null): boolean {
  return raw === "true";
}
