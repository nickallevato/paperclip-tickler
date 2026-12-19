import type { Issue } from "@paperclipai/shared";
import type { LiveRunForIssue } from "../host/api";

export function isRunActive(run: LiveRunForIssue): boolean {
  return run.status === "queued" || run.status === "running";
}

/**
 * The two states a live run can be in from a watcher's point of view: an
 * agent actually at work, or a run waiting its turn for a runner. Both show
 * up as "live", but only one of them is burning time on the ticket.
 */
export type RunPhase = "working" | "queued";

export function runPhase(run: LiveRunForIssue): RunPhase {
  return run.status === "queued" ? "queued" : "working";
}

/** How long a run has been working, or — when queued — how long it has waited. */
export function elapsedLabel(run: LiveRunForIssue, nowMs = Date.now()): string {
  const started = run.startedAt ?? run.createdAt;
  const minutes = Math.max(0, Math.round((nowMs - new Date(started).getTime()) / 60_000));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * Runtime plumbing masquerading as a status line — "startup step:
 * acp.handshake (1788ms)", "git_sync: fetching", "phase: restore" — is for
 * the run log, not a person. Anything shaped like `key: machine.token` or
 * carrying a millisecond timing is treated as not-human.
 */
export function isRuntimeStatus(message: string): boolean {
  const text = message.trim();
  if (!text) return true;
  if (/\(\d+\s*ms\)/i.test(text)) return true;
  if (/^(startup|git[_ ]sync|config[_ ]sync|adapter|restore|export|finalize|phase|step|sandbox|acp)\b[^:]*:/i.test(text)) return true;
  if (/^[a-z][\w-]*(\s[a-z][\w-]*)?:\s*[a-z][\w-]*(\.[\w-]+)+/i.test(text)) return true;
  return false;
}

/** The agent's status line, only when a person would want to read it. */
export function humanStatus(run: LiveRunForIssue): string | null {
  const said = run.lastAssistantSnippet?.trim();
  if (said) return said;
  const status = run.currentStatusMessage?.trim();
  if (status && !isRuntimeStatus(status)) return status;
  return null;
}

/**
 * The host's words for each startup step (`RUN_STARTUP_STAGE_LABELS` in
 * Paperclip's ui/src/components/task-chat/run-startup-stage.ts), so a run reads
 * the same here as in its task thread. Keyed by plain string: a stage added
 * upstream falls back to "Starting up" rather than failing to compile.
 */
const RUN_STARTUP_STAGE_LABELS: Readonly<Record<string, string>> = {
  getting_ready: "Getting ready",
  starting_environment: "Waking up",
  preparing_workspace: "Preparing workspace",
  restoring_session: "Restoring session",
  connecting_tools: "Connecting tools",
  starting_agent: "Starting agent",
};

/**
 * The host's own label for the startup step a running run is on —
 * "Preparing workspace", "Resuming session" — or null when there is none: the
 * run is queued, its agent's turn has begun, or the host predates
 * `startupStage` (before v2026.1214.0). A stage this table does not know yet
 * reads "Starting up".
 */
export function startupStep(run: LiveRunForIssue): string | null {
  const stage = run.startupStage;
  if (run.status !== "running" || !stage) return null;
  if (stage === "starting_agent" && run.startupSessionResumed) return "Resuming session";
  return RUN_STARTUP_STAGE_LABELS[stage] ?? "Starting up";
}

/**
 * Which startup step a running run is on, as "Starting · preparing workspace",
 * or null when there is none to name: the run is queued, its agent's turn has
 * begun, or the host predates `startupStage` (before v2026.1214.0) — in which
 * case every caller says exactly what it said before.
 *
 * "Starting agent" and "Resuming session" (the host's word for starting an
 * agent on a saved session) stand alone: "Starting · starting agent" says the
 * same word twice; so does an unknown stage's "Starting up".
 */
export function startupStageLabel(run: LiveRunForIssue): string | null {
  const step = startupStep(run);
  if (!step) return null;
  return /^(starting|resuming)\b/i.test(step) ? step : `Starting · ${step.toLowerCase()}`;
}

/** True while the run has only reported runtime setup so far. */
export function isStartingUp(run: LiveRunForIssue): boolean {
  if (run.lastAssistantSnippet?.trim()) return false;
  if (startupStageLabel(run)) return true;
  return !!run.currentStatusMessage?.trim() && isRuntimeStatus(run.currentStatusMessage);
}

/**
 * A run's live narration, most human first: what the agent last said, then
 * a readable status line, then its planned next step, then the ticket title,
 * then the startup step it is on, and last of all what the run is doing.
 *
 * Never `triggerDetail` or `invocationSource`. Those are the wake's plumbing —
 * "system", "assignment", "automation" — and nearly every run carries the same
 * one, so a fleet of queued runs whose tickets had not loaded read as a column
 * of "system" (PLI-274).
 *
 * A run on a private task the user cannot read says so, rather than a bare
 * "Working" that reads like a run nobody bothered to name.
 */
export function runNarration(run: LiveRunForIssue, issue: Issue | undefined): string {
  // A locked row has no narration and no ticket to fall back on.
  if (run.redacted) return runPhase(run) === "queued" ? "Private task · waiting for a runner" : "Private task";
  return (
    humanStatus(run) ||
    run.nextAction?.trim() ||
    issue?.title ||
    startupStageLabel(run) ||
    (runPhase(run) === "queued" ? "Waiting for a runner" : "Working")
  );
}
