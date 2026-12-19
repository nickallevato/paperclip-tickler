import { describe, expect, it } from "vitest";
import {
  elapsedLabel,
  humanStatus,
  isRunActive,
  isRuntimeStatus,
  isStartingUp,
  runNarration,
  startupStageLabel,
  startupStep,
} from "./runs";

const run = (overrides: Record<string, unknown>) =>
  ({
    id: "r1",
    status: "running",
    createdAt: "2026-08-21T11:00:00Z",
    startedAt: "2026-08-21T11:05:00Z",
    currentStatusMessage: null,
    lastAssistantSnippet: null,
    nextAction: null,
    triggerDetail: "trigger",
    invocationSource: "schedule",
    ...overrides,
  }) as never;

describe("run helpers", () => {
  it("prefers the live status message, then next action, then the issue title", () => {
    const issue = { title: "Write the report" } as never;
    expect(runNarration(run({ lastAssistantSnippet: "I've drafted section 2 and am checking the figures.", currentStatusMessage: "tool: read_file" }), issue)).toBe("I've drafted section 2 and am checking the figures.");
    expect(runNarration(run({ currentStatusMessage: "Drafting section 2" }), issue)).toBe("Drafting section 2");
    expect(runNarration(run({ nextAction: "Summarise findings" }), issue)).toBe("Summarise findings");
    expect(runNarration(run({}), issue)).toBe("Write the report");
    // The wake's plumbing ("system", "assignment") is never the narration.
    expect(runNarration(run({}), undefined)).toBe("Working");
    expect(runNarration(run({ status: "queued" }), undefined)).toBe("Waiting for a runner");
  });

  it("names a run on a private task the user cannot read as private", () => {
    expect(runNarration(run({ redacted: true, triggerDetail: null }), undefined)).toBe("Private task");
    expect(runNarration(run({ redacted: true, status: "queued" }), undefined)).toBe("Private task · waiting for a runner");
  });

  it("labels elapsed time from startedAt and knows which statuses are active", () => {
    const now = Date.parse("2026-08-21T12:30:00Z");
    expect(elapsedLabel(run({}), now)).toBe("1h 25m");
    expect(elapsedLabel(run({ startedAt: null, createdAt: "2026-08-21T12:20:00Z" }), now)).toBe("10m");
    expect(isRunActive(run({ status: "queued" }))).toBe(true);
    expect(isRunActive(run({ status: "completed" }))).toBe(false);
  });
});

describe("runtime status filtering", () => {
  it("recognises plumbing and keeps prose", () => {
    expect(isRuntimeStatus("startup step: acp.handshake (1788ms)")).toBe(true);
    expect(isRuntimeStatus("git_sync: fetching origin")).toBe(true);
    expect(isRuntimeStatus("phase: restore")).toBe(true);
    expect(isRuntimeStatus("Checking the Q3 figures against the ledger")).toBe(false);
    expect(isRuntimeStatus("Waiting on Nick: which vendor?")).toBe(false);
  });

  it("hides runtime lines from the narration and flags the run as starting up", () => {
    const starting = run({ currentStatusMessage: "startup step: acp.handshake (1788ms)" });
    expect(humanStatus(starting)).toBeNull();
    expect(isStartingUp(starting)).toBe(true);
    expect(runNarration(starting, { title: "Write the report" } as never)).toBe("Write the report");
    const talking = run({ currentStatusMessage: "startup step: acp.handshake (1788ms)", lastAssistantSnippet: "Drafting now." });
    expect(humanStatus(talking)).toBe("Drafting now.");
    expect(isStartingUp(talking)).toBe(false);
  });
});

describe("startup stage (Paperclip v2026.1214.0+)", () => {
  it("names each stage in the host's words", () => {
    const label = (startupStage: string, startupSessionResumed = false) =>
      startupStageLabel(run({ startupStage, startupSessionResumed }));
    expect(label("getting_ready")).toBe("Starting · getting ready");
    expect(label("starting_environment")).toBe("Starting · waking up");
    expect(label("preparing_workspace")).toBe("Starting · preparing workspace");
    expect(label("restoring_session")).toBe("Starting · restoring session");
    expect(label("connecting_tools")).toBe("Starting · connecting tools");
    // Not "Starting · starting agent".
    expect(label("starting_agent")).toBe("Starting agent");
    expect(label("starting_agent", true)).toBe("Resuming session");
    // Only the agent step resumes; elsewhere the flag changes nothing.
    expect(label("connecting_tools", true)).toBe("Starting · connecting tools");
  });

  it("gives the bare step for the row, and survives a stage it does not know", () => {
    expect(startupStep(run({ startupStage: "preparing_workspace" }))).toBe("Preparing workspace");
    expect(startupStep(run({ startupStage: "starting_agent", startupSessionResumed: true }))).toBe("Resuming session");
    expect(startupStep(run({ startupStage: "warming_cache" }))).toBe("Starting up");
    expect(startupStageLabel(run({ startupStage: "warming_cache" }))).toBe("Starting up");
  });

  it("says nothing when there is no stage, or the run is not running", () => {
    // Hosts before v2026.1214.0 do not send the field at all.
    expect(startupStageLabel(run({}))).toBeNull();
    expect(startupStageLabel(run({ startupStage: null }))).toBeNull();
    expect(startupStageLabel(run({ startupStage: "preparing_workspace", status: "queued" }))).toBeNull();
    expect(startupStageLabel(run({ startupStage: "preparing_workspace", status: "succeeded" }))).toBeNull();
    expect(startupStep(run({ status: "queued", startupStage: "getting_ready" }))).toBeNull();
  });

  it("counts as starting up, and narrates a run with no ticket", () => {
    const starting = run({ startupStage: "preparing_workspace" });
    expect(isStartingUp(starting)).toBe(true);
    expect(runNarration(starting, undefined)).toBe("Starting · preparing workspace");
    // The ticket title and anything the agent said still come first.
    expect(runNarration(starting, { title: "Write the report" } as never)).toBe("Write the report");
    expect(isStartingUp(run({ startupStage: "starting_agent", lastAssistantSnippet: "On it." }))).toBe(false);
  });

  it("leaves a run without the field exactly as before", () => {
    expect(isStartingUp(run({}))).toBe(false);
    expect(runNarration(run({}), undefined)).toBe("Working");
  });
});
