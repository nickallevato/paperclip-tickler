import type { AttentionItem, Issue } from "@paperclipai/shared";

/**
 * Approve / Request changes on a review row, without leaving Tickler.
 *
 * Paperclip v2026.1221.0 (#24330) lets a human reviewer or approver record a
 * stage decision in one `PATCH /api/issues/:id`: the status, a required note,
 * and a fence (`expectedExecutionStageId` + `expectedExecutionStageAttemptId`)
 * so a stale tab or a double click cannot land on a later stage or round. This
 * is the same request the host's ExecutionStageDecisionCard sends; the helpers
 * here mirror its `getPendingExecutionStageForUser` and
 * `buildExecutionStageDecisionUpdate` (ui/src/lib/issue-execution-policy.ts).
 *
 * The attention feed does not carry the stage id (it only goes into the item's
 * change fingerprint), so the row fetches the issue once when it is opened.
 */

/**
 * Whether a review row may offer the inline decision at all, before anything
 * is fetched. Stalled reviews have no reviewer to decide for ("Choose review
 * path" is a host-only flow), and a review folded under a pending approval is
 * decided on that approval, so both keep their Open link.
 */
export function isReviewDecisionCandidate(item: AttentionItem): boolean {
  if (item.sourceKind !== "review" || item.subject.kind !== "issue") return false;
  if (item.subject.metadata?.reviewAttentionState === "stalled") return false;
  const lead = (item as { obligationLeadId?: unknown }).obligationLeadId;
  if (typeof lead === "string" && lead.startsWith("approval:")) return false;
  return true;
}

export interface PendingReviewStage {
  stageId: string;
  stageAttemptId: string | null;
  stageType: "review" | "approval";
  /** Request changes needs someone to hand the work back to. */
  canRequestChanges: boolean;
}

/**
 * The stage waiting on `viewerId`, or null when there is nothing for them to
 * decide here.
 *
 * Also the feature check. A host older than v2026.1221.0 strips unknown keys
 * from the update, so the fence would be dropped silently rather than refused.
 * `currentStageAttemptId` arrived in the same change as the fence, so an
 * execution state without that key (whatever its value) means the host can't
 * be trusted to fence, and the row keeps its Open link instead.
 */
export function pendingReviewStageForViewer(
  issue: Pick<Issue, "status" | "executionState"> | null | undefined,
  viewerId: string | null | undefined,
): PendingReviewStage | null {
  if (!issue || !viewerId) return null;
  if (issue.status === "done" || issue.status === "cancelled") return null;
  const state = issue.executionState;
  if (!state || state.status !== "pending" || !state.currentStageId) return null;
  if (!("currentStageAttemptId" in state)) return null;
  if (state.currentStageType !== "review" && state.currentStageType !== "approval") return null;
  const participant = state.currentParticipant;
  if (participant?.type !== "user" || participant.userId !== viewerId) return null;
  return {
    stageId: state.currentStageId,
    stageAttemptId: state.currentStageAttemptId ?? null,
    stageType: state.currentStageType,
    canRequestChanges: Boolean(state.returnAssignee),
  };
}

export type ReviewDecision = "approve" | "request_changes";

export interface ReviewDecisionUpdate {
  status: "done" | "in_progress";
  comment: string;
  expectedExecutionStageId: string;
  expectedExecutionStageAttemptId: string | null;
}

/** The PATCH body. Paperclip rejects either decision without a note. */
export function buildReviewDecisionUpdate(
  stage: Pick<PendingReviewStage, "stageId" | "stageAttemptId">,
  decision: ReviewDecision,
  note: string,
): ReviewDecisionUpdate {
  return {
    status: decision === "approve" ? "done" : "in_progress",
    comment: note.trim(),
    expectedExecutionStageId: stage.stageId,
    expectedExecutionStageAttemptId: stage.stageAttemptId ?? null,
  };
}

const FENCE_CODES = new Set(["execution_stage_changed", "execution_stage_participant_mismatch"]);

/**
 * A 409 from the fence: the stage or round moved on, or you are no longer the
 * reviewer. Never retried — the decision was made against something that is
 * gone, so the row refreshes and says so.
 */
export function isReviewFenceConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { status, body } = error as { status?: unknown; body?: unknown };
  if (status !== 409 || !body || typeof body !== "object") return false;
  // The host's error handler copies `details.code` to the top level too.
  const top = (body as { code?: unknown }).code;
  const details = (body as { details?: unknown }).details;
  const nested = details && typeof details === "object" ? (details as { code?: unknown }).code : undefined;
  return [top, nested].some((code) => typeof code === "string" && FENCE_CODES.has(code));
}
