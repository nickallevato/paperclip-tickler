import type { Approval, AttentionFeed, AttentionItem } from "@paperclipai/shared";

/**
 * Who an attention item is for, as Paperclip v2026.1214.0 files it (PAP-749):
 *
 *   mine        — addressed to the signed-in person: the host's "For you" view,
 *                 and the only thing its sidebar badge (`deskBadgeCount`) counts.
 *   unassigned  — nobody owns it yet: the host's "Unassigned" pool. Anyone on
 *                 the board can claim it.
 *   company     — a company-wide alert: the host's "Company" view.
 *   other       — addressed to somebody else. The host shows these only in its
 *                 "Everyone" view.
 *
 * Need-you counts `mine` only, so Tickler and the host badge give one number.
 * A host older than 1214 sends no audience at all; every item is then `mine`,
 * which is what Tickler counted before audiences existed.
 */
export type TicklerAudience = "mine" | "unassigned" | "company" | "other";

/** The audience shape 1214 sends. Read loosely: older hosts omit it. */
interface AudienceField {
  kind?: unknown;
  userId?: unknown;
  alsoInCompany?: unknown;
}

function audienceField(item: Pick<AttentionItem, "id">): AudienceField | null {
  const audience = (item as { audience?: unknown }).audience;
  return audience && typeof audience === "object" ? (audience as AudienceField) : null;
}

/**
 * `viewerId` is the signed-in user, or null while the session is loading. An
 * item addressed to a person counts as yours until the session says otherwise:
 * the feed only names other people on a board with more than one member, and
 * a count that briefly runs high is the safe way for a reminder to be wrong.
 */
export function attentionAudience(item: Pick<AttentionItem, "id">, viewerId: string | null | undefined): TicklerAudience {
  const audience = audienceField(item);
  if (!audience) return "mine";
  switch (audience.kind) {
    case "user": {
      const userId = typeof audience.userId === "string" ? audience.userId : null;
      return !viewerId || !userId || userId === viewerId ? "mine" : "other";
    }
    case "pool":
      return "unassigned";
    case "company":
      return "company";
    default:
      // A kind this build does not know: keep it in front of you rather than
      // losing it.
      return "mine";
  }
}

export function isForViewer(item: Pick<AttentionItem, "id">, viewerId: string | null | undefined): boolean {
  return attentionAudience(item, viewerId) === "mine";
}

/**
 * The pending approvals that are yours. An approval reaches the queue from the
 * approvals list, and its audience lives on its twin in the attention feed;
 * one with no twin (an older host, or a feed still loading) stays yours.
 */
export function approvalsForViewer(
  approvals: ReadonlyArray<Approval>,
  feed: AttentionFeed | undefined,
  viewerId: string | null | undefined,
): ReadonlyArray<Approval> {
  if (approvals.length === 0) return approvals;
  const audienceById = new Map<string, TicklerAudience>();
  for (const item of feed?.items ?? []) {
    if (item.sourceKind === "approval") audienceById.set(item.subject.id, attentionAudience(item, viewerId));
  }
  return approvals.filter((approval) => (audienceById.get(approval.id) ?? "mine") === "mine");
}

/**
 * Whether Claim can make this item yours. Mirrors the host's
 * `attentionItemClaimable` (ui/src/lib/attention-views.ts @ v2026.1214.0):
 * only a source with an addressee field can store an owner — thread requests,
 * at 1214 — and only while nobody owns it, in Unassigned or moved on to
 * Company after a week without an owner. The route answers 422 otherwise.
 */
const CLAIMABLE_SOURCE_KINDS: ReadonlySet<string> = new Set(["issue_thread_interaction"]);

export function isClaimable(item: Pick<AttentionItem, "id" | "sourceKind">): boolean {
  const audience = audienceField(item);
  if (!audience || audience.userId) return false;
  if (audience.kind !== "pool" && audience.kind !== "company") return false;
  return CLAIMABLE_SOURCE_KINDS.has(item.sourceKind);
}
