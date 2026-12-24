import { describe, expect, it } from "vitest";
import type { AttentionItem, Issue } from "@paperclipai/shared";
import { ApiError } from "../host/api";
import {
  buildReviewDecisionUpdate,
  isReviewDecisionCandidate,
  isReviewFenceConflict,
  pendingReviewStageForViewer,
} from "./review-decision";

const review = (extra: Record<string, unknown> = {}, metadata: Record<string, unknown> = {}) =>
  ({
    id: "review:i-1",
    sourceKind: "review",
    subject: { kind: "issue", id: "i-1", metadata },
    obligationLeadId: null,
    ...extra,
  }) as never as AttentionItem;

type State = NonNullable<Issue["executionState"]>;
const state = (extra: Partial<State> = {}): State =>
  ({
    status: "pending",
    currentStageId: "stage-1",
    currentStageAttemptId: "attempt-1",
    currentStageIndex: 0,
    currentStageType: "review",
    currentParticipant: { type: "user", userId: "me" },
    returnAssignee: { type: "agent", agentId: "a-1" },
    reviewRequest: null,
    completedStageIds: [],
    lastDecisionId: null,
    lastDecisionOutcome: null,
    ...extra,
  }) as State;
const issue = (executionState: State | null, status = "in_review") =>
  ({ status, executionState }) as Pick<Issue, "status" | "executionState">;

describe("isReviewDecisionCandidate", () => {
  it("offers the decision on a plain review row", () => {
    expect(isReviewDecisionCandidate(review())).toBe(true);
  });
  it("keeps stalled reviews on the deep link", () => {
    expect(isReviewDecisionCandidate(review({}, { reviewAttentionState: "stalled" }))).toBe(false);
  });
  it("keeps a review covered by a pending approval on the approval path", () => {
    expect(isReviewDecisionCandidate(review({ obligationLeadId: "approval:approval:ap-1" }))).toBe(false);
  });
  it("ignores other kinds", () => {
    expect(isReviewDecisionCandidate(review({ sourceKind: "blocker_attention" }))).toBe(false);
  });
});

describe("pendingReviewStageForViewer", () => {
  it("returns the stage when you are the reviewer", () => {
    expect(pendingReviewStageForViewer(issue(state()), "me")).toEqual({
      stageId: "stage-1",
      stageAttemptId: "attempt-1",
      stageType: "review",
      canRequestChanges: true,
    });
  });
  it("covers approval stages too", () => {
    expect(pendingReviewStageForViewer(issue(state({ currentStageType: "approval" })), "me")?.stageType).toBe("approval");
  });
  it("is null when someone else is the participant", () => {
    expect(pendingReviewStageForViewer(issue(state({ currentParticipant: { type: "user", userId: "them" } })), "me")).toBeNull();
    expect(pendingReviewStageForViewer(issue(state({ currentParticipant: { type: "agent", agentId: "a-2" } })), "me")).toBeNull();
  });
  it("is null with no viewer, a closed issue, or a stage that isn't pending", () => {
    expect(pendingReviewStageForViewer(issue(state()), null)).toBeNull();
    expect(pendingReviewStageForViewer(issue(state(), "done"), "me")).toBeNull();
    expect(pendingReviewStageForViewer(issue(state(), "cancelled"), "me")).toBeNull();
    expect(pendingReviewStageForViewer(issue(state({ status: "completed" as State["status"] })), "me")).toBeNull();
    expect(pendingReviewStageForViewer(issue(null), "me")).toBeNull();
  });
  it("offers no Request changes without someone to return the work to", () => {
    expect(pendingReviewStageForViewer(issue(state({ returnAssignee: null })), "me")?.canRequestChanges).toBe(false);
  });
  it("accepts a null attempt id: the key is what proves the host fences", () => {
    expect(pendingReviewStageForViewer(issue(state({ currentStageAttemptId: null })), "me")?.stageAttemptId).toBeNull();
  });
  it("is null on an older host whose state has no attempt-id key", () => {
    const old = state();
    delete (old as Partial<State>).currentStageAttemptId;
    expect(pendingReviewStageForViewer(issue(old), "me")).toBeNull();
  });
});

describe("buildReviewDecisionUpdate", () => {
  const stage = { stageId: "stage-1", stageAttemptId: "attempt-1" };
  it("approves as done with the trimmed note and both fence fields", () => {
    expect(buildReviewDecisionUpdate(stage, "approve", "  ship it ")).toEqual({
      status: "done",
      comment: "ship it",
      expectedExecutionStageId: "stage-1",
      expectedExecutionStageAttemptId: "attempt-1",
    });
  });
  it("requests changes as in_progress and sends a null attempt as null", () => {
    expect(buildReviewDecisionUpdate({ stageId: "s", stageAttemptId: null }, "request_changes", "fix x")).toEqual({
      status: "in_progress",
      comment: "fix x",
      expectedExecutionStageId: "s",
      expectedExecutionStageAttemptId: null,
    });
  });
});

describe("isReviewFenceConflict", () => {
  it("recognises both fence codes, nested or top-level", () => {
    expect(isReviewFenceConflict(new ApiError("x", 409, { details: { code: "execution_stage_changed" } }))).toBe(true);
    expect(isReviewFenceConflict(new ApiError("x", 409, { code: "execution_stage_participant_mismatch" }))).toBe(true);
  });
  it("ignores other conflicts and other statuses", () => {
    expect(isReviewFenceConflict(new ApiError("x", 409, { code: "something_else" }))).toBe(false);
    expect(isReviewFenceConflict(new ApiError("x", 422, { code: "execution_stage_changed" }))).toBe(false);
    expect(isReviewFenceConflict(new Error("x"))).toBe(false);
    expect(isReviewFenceConflict(null)).toBe(false);
  });
});
