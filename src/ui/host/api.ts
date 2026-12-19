/**
 * Typed client for the core Paperclip HTTP APIs that Tickler reads.
 *
 * Plugin UI runs as same-origin trusted JavaScript, and manifest capabilities
 * gate worker-side host RPC only — they do not restrict plugin UI from calling
 * ordinary Paperclip HTTP APIs (PLUGIN_SPEC.md, "Current implementation
 * caveats" — not a numbered section; §24 is Operator UX). So Tickler keeps
 * talking to the same endpoints it always did, carrying the session cookie.
 *
 * This module deliberately implements ONLY the methods Tickler calls. The host's
 * own api modules carry dozens more; copying them wholesale would create a
 * large surface that silently drifts from upstream without anything exercising
 * it. If Tickler needs a new endpoint, add it here with a test.
 *
 * Mirrors ui/src/api/client.ts (paperclip @ canary/v2026.807.0-canary.13).
 */
import type {
  Agent,
  Approval,
  AttentionFeed,
  Company,
  CostByAgent,
  DashboardSummary,
  Issue,
  IssueComment,
  IssueThreadInteraction,
  Project,
  RoutineListItem,
  RoutineRun,
  SidebarBadges,
  SidebarOrderPreference,
  WorkTimelineResult,
} from "@paperclipai/shared";
import { demoRespond, isDemoActive } from "../demo/demo-runtime";
import { PLUGIN_ID } from "../../plugin-id";
import type { TicklerDecisionHistoryPage } from "../lib/handled";
import type { InstalledPluginRecord } from "../lib/plugin-reload";
import type { NpmPackument } from "../lib/rollback";
import { NPM_LATEST_URL, NPM_PACKUMENT_URL, npmTarballUrl } from "../lib/self-update";

const BASE = "/api";

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Demo mode short-circuits every call before it can reach the network. This
  // is the only seam that does so, which is what makes the guarantee hold: a
  // component cannot leak real data by forgetting about demo mode, because
  // every read it can make comes through here. `demoRespond` raises rather
  // than returning undefined for an unknown path, so an unmapped endpoint
  // surfaces as a failed query instead of quietly hitting the real server.
  if (isDemoActive()) {
    const parsedBody = typeof init?.body === "string" ? safeJson(init.body) : undefined;
    return demoRespond(init?.method ?? "GET", path, parsedBody) as T;
  }

  const headers = new Headers(init?.headers ?? undefined);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => null);
    throw new ApiError(
      (errorBody as { error?: string } | null)?.error ?? `Request failed: ${res.status}`,
      res.status,
      errorBody,
    );
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** Request bodies are serialized before they reach `request`; demo writes need them back. */
function safeJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body ?? {}) }),
};

// ---------------------------------------------------------------------------
// Company-scoped reads
// ---------------------------------------------------------------------------

export const agentsApi = {
  list: (companyId: string) => api.get<Agent[]>(`/companies/${companyId}/agents`),
};

export const projectsApi = {
  list: (companyId: string) => api.get<Project[]>(`/companies/${companyId}/projects`),
};

export const dashboardApi = {
  summary: (companyId: string) => api.get<DashboardSummary>(`/companies/${companyId}/dashboard`),
};

/**
 * Token usage. There is no company-level token total in the API — the
 * dashboard summary carries costs in cents only — so Tickler sums the per-agent
 * breakdown, which is the coarsest endpoint that reports tokens at all.
 *
 * `from`/`to` are ISO dates; omitting them gives the endpoint's default range.
 */
export const costsApi = {
  byAgent: (companyId: string, from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return api.get<CostByAgent[]>(`/companies/${companyId}/costs/by-agent${qs ? `?${qs}` : ""}`);
  },
};

/**
 * Routines. The list endpoint returns each routine with its triggers
 * (including nextRunAt / lastFiredAt / lastResult) and its last run, which is
 * everything Tickler needs to say whether the schedule is actually firing —
 * no per-routine follow-up calls.
 */
export const routinesApi = {
  list: (companyId: string) => api.get<RoutineListItem[]>(`/companies/${companyId}/routines`),
  /**
   * Run now — the same call the host's Routines page makes (ui/src/api/routines.ts),
   * logged as `routine.run_triggered`. Project, assignee and workspace come
   * from the routine's defaults. The host 403s anyone who cannot assign tasks
   * in the routine's company.
   */
  run: (routineId: string, variables?: Record<string, string | number | boolean>) =>
    api.post<RoutineRun>(`/routines/${encodeURIComponent(routineId)}/run`, {
      source: "manual",
      ...(variables && Object.keys(variables).length > 0 ? { variables } : {}),
    }),
};

export const sidebarBadgesApi = {
  get: (companyId: string) => api.get<SidebarBadges>(`/companies/${companyId}/sidebar-badges`),
};

/** Only the decision-history filters Tickler passes. See `lib/handled`. */
export interface DecisionHistoryParams {
  scope?: "mine" | "all";
  /** Strict ISO datetime (`Date#toISOString`); the route rejects anything else. */
  since?: string;
  limit?: number;
  cursor?: string;
}

export const attentionApi = {
  /**
   * The whole feed in one response. Since Paperclip v2026.1001.0 the route
   * pages its items 50 at a time unless asked for `all`, and Tickler never
   * followed `nextCursor`, so an org with more than 50 open items lost the
   * rest from the queue and every count. `all=true` is how the host's own
   * pages ask for the unpaged feed; open decisions are still capped at 500
   * on the server. Older hosts ignore the parameter and were unpaged anyway.
   */
  list: (companyId: string, options: { includeDismissed?: boolean } = {}) => {
    const params = new URLSearchParams({ all: "true" });
    if (options.includeDismissed) params.set("includeDismissed", "true");
    return api.get<AttentionFeed>(`/companies/${companyId}/attention?${params.toString()}`);
  },
  /**
   * Claim an Unassigned item: you become its addressee, so it moves to your
   * For you and leaves everyone else's pool (Paperclip v2026.1214.0+, the
   * call the host's Decisions page makes). Board users only; it changes where
   * the item shows, never who may answer it. Only claimable items
   * (lib/audience `isClaimable`) are offered it.
   */
  claim: (companyId: string, sourceKind: string, sourceId: string) =>
    api.post<{ sourceKind: string; sourceId: string; claimedByUserId: string; alreadyClaimed: boolean }>(
      `/companies/${encodeURIComponent(companyId)}/attention/${encodeURIComponent(sourceKind)}/${encodeURIComponent(sourceId)}/claim`,
      {},
    ),
  /**
   * Decision history (Paperclip v2026.1214.0+; an older host 404s). Board
   * users only. The response type is Tickler's own — see `lib/handled`.
   */
  history: (companyId: string, params: DecisionHistoryParams = {}) => {
    const search = new URLSearchParams();
    if (params.scope) search.set("scope", params.scope);
    if (params.since) search.set("since", params.since);
    if (params.limit) search.set("limit", String(params.limit));
    if (params.cursor) search.set("cursor", params.cursor);
    const qs = search.toString();
    return api.get<TicklerDecisionHistoryPage>(
      `/companies/${companyId}/attention/history${qs ? `?${qs}` : ""}`,
    );
  },
};

/**
 * Decide-by, snooze and archive for one attention item — the same writes
 * Paperclip's own DecisionTriageStrip makes (ui/src/api/decisionQueues.ts),
 * so a day set in Tickler is the day the host's Decisions page shows.
 *
 * Keyed by the item's source identity: `item.sourceKind` and
 * `item.subject.id`, never `item.id`.
 *
 * `decideBy` is a preset ("today" | "this_week" | "whenever") or a calendar
 * date (YYYY-MM-DD); null clears it. `snoozedUntil` is an ISO timestamp; null
 * wakes the item. The server needs at least one of the two.
 */
export interface DecisionTriageUpdate {
  decideBy?: string | null;
  snoozedUntil?: string | null;
}

const triagePath = (companyId: string, sourceKind: string, sourceId: string) =>
  `${encodeURIComponent(companyId)}/decision-triage/${encodeURIComponent(sourceKind)}/${encodeURIComponent(sourceId)}`;

const retentionPath = (companyId: string, sourceKind: string, sourceId: string) =>
  `${encodeURIComponent(companyId)}/decision-retention/${encodeURIComponent(sourceKind)}/${encodeURIComponent(sourceId)}`;

export const decisionTriageApi = {
  update: (companyId: string, sourceKind: string, sourceId: string, update: DecisionTriageUpdate) =>
    api.put<unknown>(`/companies/${triagePath(companyId, sourceKind, sourceId)}`, update),
  /** Takes the item off the feed; `revive` brings it back. */
  archive: (companyId: string, sourceKind: string, sourceId: string) =>
    api.post<unknown>(`/companies/${retentionPath(companyId, sourceKind, sourceId)}/archive`),
  revive: (companyId: string, sourceKind: string, sourceId: string) =>
    api.post<unknown>(`/companies/${retentionPath(companyId, sourceKind, sourceId)}/revive`),
};

// ---------------------------------------------------------------------------
// Live runs
// ---------------------------------------------------------------------------

/**
 * Mirrors ui/src/api/heartbeats.ts, minus `livenessState` and `outputSilence`.
 *
 * Those two are typed by indexing into `HeartbeatRun`, which drags in a long
 * chain of host-internal run types. Tickler reads neither — it uses id, status,
 * invocationSource, triggerDetail, startedAt, createdAt, agentName, issueId,
 * currentStatusMessage, nextAction and startupStage — so they are omitted rather than
 * vendored along with their whole dependency chain.
 */
export interface LiveRunForIssue {
  id: string;
  status: string;
  invocationSource: string;
  triggerDetail: string | null;
  contextCommentId?: string | null;
  contextWakeCommentId?: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  agentId: string;
  agentName: string;
  adapterType: string;
  logBytes?: number | null;
  lastOutputBytes?: number | null;
  issueId?: string | null;
  livenessReason?: string | null;
  continuationAttempt?: number;
  lastUsefulActionAt?: string | null;
  nextAction?: string | null;
  currentStatusMessage?: string | null;
  currentStatusUpdatedAt?: string | null;
  currentToolName?: string | null;
  lastAssistantSnippet?: string | null;
  lastEventAt?: string | null;
  /**
   * The startup step a running run is on, between its claim and the agent's
   * first turn (Paperclip v2026.1214.0+, `RunStartupStage` in core) — e.g.
   * `preparing_workspace`. Null once the agent's turn starts; absent on older
   * hosts. A plain string, so a stage added upstream cannot break the type.
   */
  startupStage?: string | null;
  /** With `startupStage: "starting_agent"`: the agent is resuming a saved session. */
  startupSessionResumed?: boolean;
  /**
   * The run is on a private task this user cannot read (Paperclip
   * v2026.1023.0+). The host sends a locked row: identity, status and timing
   * only — no `issueId`, `triggerDetail`, status message or activity
   * timestamps, whatever the types above say.
   */
  redacted?: boolean;
}

export const heartbeatsApi = {
  liveRunsForCompany: (
    companyId: string,
    options?: number | { minCount?: number; limit?: number },
  ) => {
    const searchParams = new URLSearchParams();
    if (typeof options === "number") {
      searchParams.set("minCount", String(options));
    } else if (options) {
      if (options.minCount) searchParams.set("minCount", String(options.minCount));
      if (options.limit) searchParams.set("limit", String(options.limit));
    }
    const qs = searchParams.toString();
    return api.get<LiveRunForIssue[]>(`/companies/${companyId}/live-runs${qs ? `?${qs}` : ""}`);
  },
  /**
   * Recent runs, newest first, with their `usageJson` — the only per-run token
   * source the host has. Not `summary=true`: that mode nulls `usageJson`.
   * There is no time filter, only `limit` (server max 1000), so the caller asks
   * for enough runs to reach back as far as it needs. Gated on run-telemetry
   * read, like live-runs.
   */
  runsForCompany: (companyId: string, limit: number) =>
    api.get<HeartbeatRunUsageRow[]>(`/companies/${companyId}/heartbeat-runs?limit=${limit}`),
};

/** The slice of a heartbeat run the usage chart reads (lib/usage). */
export interface HeartbeatRunUsageRow {
  id: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  usageJson: Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------
// Work timeline
// ---------------------------------------------------------------------------

export interface WorkTimelineParams {
  from?: string;
  to?: string;
  limit?: number;
}

function timelineQuery(params: WorkTimelineParams): string {
  const search = new URLSearchParams();
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  if (params.limit) search.set("limit", String(params.limit));
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const workTimelineApi = {
  get: (companyId: string, params: WorkTimelineParams = {}) =>
    api.get<WorkTimelineResult>(`/companies/${companyId}/timeline${timelineQuery(params)}`),
};

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

/** Only the filters Tickler passes. See the module doc for why this is narrow. */
export interface IssueListFilters {
  status?: string;
  limit?: number;
}

function issueListSearchParams(filters?: IssueListFilters) {
  const params = new URLSearchParams();
  if (filters?.status) params.set("status", filters.status);
  if (filters?.limit) params.set("limit", String(filters.limit));
  return params;
}

export const issuesApi = {
  list: (companyId: string, filters?: IssueListFilters) => {
    const qs = issueListSearchParams(filters).toString();
    return api.get<Issue[]>(`/companies/${companyId}/issues${qs ? `?${qs}` : ""}`);
  },
  get: (id: string) => api.get<Issue>(`/issues/${id}`),
  create: (companyId: string, data: Record<string, unknown>) =>
    api.post<Issue>(`/companies/${companyId}/issues`, data),
  update: (id: string, data: Record<string, unknown>) =>
    api.patch<Issue>(`/issues/${id}`, data),
  addComment: (id: string, body: string, reopen?: boolean, interrupt?: boolean) =>
    api.post<IssueComment>(`/issues/${id}/comments`, {
      body,
      ...(reopen === undefined ? {} : { reopen }),
      ...(interrupt === undefined ? {} : { interrupt }),
    }),
  listInteractions: (id: string) => api.get<IssueThreadInteraction[]>(`/issues/${id}/interactions`),
  acceptInteraction: (id: string, interactionId: string, data?: { selectedOptionIds?: string[] }) =>
    api.post<IssueThreadInteraction>(`/issues/${id}/interactions/${interactionId}/accept`, data ?? {}),
  rejectInteraction: (id: string, interactionId: string, reason?: string) =>
    api.post<IssueThreadInteraction>(`/issues/${id}/interactions/${interactionId}/reject`, reason ? { reason } : {}),
  respondInteraction: (
    id: string,
    interactionId: string,
    data: { answers: Array<{ questionId: string; optionIds: string[]; otherText?: string | null }>; summaryMarkdown?: string | null },
  ) => api.post<IssueThreadInteraction>(`/issues/${id}/interactions/${interactionId}/respond`, data),
  /** Moves a pending request into the thread's history; it stays answerable there. */
  dismissInteraction: (id: string, interactionId: string) =>
    api.post<IssueThreadInteraction>(`/issues/${id}/interactions/${interactionId}/dismiss`, {}),
};

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------

export const approvalsApi = {
  list: (companyId: string, status?: string) =>
    api.get<Approval[]>(
      `/companies/${companyId}/approvals${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  approve: (id: string, decisionNote?: string) =>
    api.post<Approval>(`/approvals/${id}/approve`, { decisionNote }),
  reject: (id: string, decisionNote?: string) =>
    api.post<Approval>(`/approvals/${id}/reject`, { decisionNote }),
  listIssues: (id: string) => api.get<Issue[]>(`/approvals/${id}/issues`),
};

// ---------------------------------------------------------------------------
// Auth + companies
// ---------------------------------------------------------------------------

export type AuthSession = {
  user?: { id: string; name?: string | null; email?: string | null } | null;
  session?: { userId: string } | null;
} | null;

export const authApi = {
  /**
   * Returns null rather than throwing when unauthenticated — Tickler renders a
   * signed-out state instead of an error boundary.
   */
  getSession: async (): Promise<AuthSession> => {
    // Bypasses `request`, so it needs its own demo guard.
    if (isDemoActive()) return demoRespond("GET", "/auth/get-session") as AuthSession;
    const res = await fetch("/api/auth/get-session", {
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return res.json().catch(() => null) as Promise<AuthSession>;
  },
};

export const companiesApi = {
  list: () => api.get<Company[]>("/companies"),
};

/**
 * Read-only: Tickler sorts panes by the user's sidebar company order but never
 * reorders it, so the update half of the host's sidebarPreferencesApi is not
 * carried.
 */
export const sidebarPreferencesApi = {
  getCompanyOrder: () => api.get<SidebarOrderPreference>("/sidebar-preferences/me"),
};

/**
 * Tickler's own registration, and the host's in-place upgrade for it — see
 * `lib/plugin-reload` for why. Reading needs board access; upgrading needs an
 * instance admin, and the host answers anyone else with a 403.
 */
export const pluginSelfApi = {
  get: () => api.get<InstalledPluginRecord>(`/plugins/${PLUGIN_ID}`),
  /**
   * Re-register Tickler in place, keeping its config.
   *
   * With no `version` the host re-reads a local-path install from disk and
   * fetches the `latest` dist-tag for an npm install. Passing the version means
   * the update that lands is the one the button was labelled with, rather than
   * whatever npm's `latest` has become since the check.
   */
  upgrade: (version?: string) =>
    api.post<InstalledPluginRecord>(
      `/plugins/${PLUGIN_ID}/upgrade`,
      version ? { version } : {},
    ),
};

/**
 * The npm registry, read anonymously, for exactly one thing: the version of
 * Tickler that `npm install` would land right now. See `lib/self-update`.
 *
 * Cross-origin and outside `request`, so it carries no credentials and gets no
 * demo short-circuit of its own — callers gate it on demo mode. A registry that
 * cannot be reached raises, and the caller treats that as "don't know".
 */
export const npmRegistryApi = {
  latestVersion: async (): Promise<string | null> => {
    const res = await fetch(NPM_LATEST_URL, {
      credentials: "omit",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new ApiError(`npm registry: ${res.status}`, res.status, null);
    const body = (await res.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : null;
  },
  /**
   * Whether npm will hand over this version's tarball yet. `false` on a 404 —
   * the window after a release where `latest` is ahead of the file — and a
   * raise for anything else, which the caller treats as "don't know".
   */
  tarballReady: async (version: string): Promise<boolean> => {
    const res = await fetch(npmTarballUrl(version), {
      method: "HEAD",
      credentials: "omit",
      // A cached 404 from the first look would keep it "publishing" forever.
      cache: "no-store",
    });
    if (res.ok) return true;
    if (res.status === 404) return false;
    throw new ApiError(`npm registry: ${res.status}`, res.status, null);
  },
  /**
   * Whether the version list `npm install` reads names this version yet — the
   * abbreviated document, which npm's CDN caches apart from the full one and
   * from the tarball (PLI-413). `false` when it does not; a raise when the
   * registry does not answer.
   */
  versionListed: async (version: string): Promise<boolean> => {
    const res = await fetch(NPM_PACKUMENT_URL, {
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/vnd.npm.install-v1+json" },
    });
    if (!res.ok) throw new ApiError(`npm registry: ${res.status}`, res.status, null);
    const body = (await res.json()) as { versions?: Record<string, unknown> };
    return Boolean(body.versions && Object.hasOwn(body.versions, version));
  },
  /**
   * Whether `npm install <pkg>@<version>` can succeed from here: the tarball is
   * served and the version list names it. `false` while either still lags.
   */
  installable: async (version: string): Promise<boolean> => {
    const [tarball, listed] = await Promise.all([
      npmRegistryApi.tarballReady(version),
      npmRegistryApi.versionListed(version),
    ]);
    return tarball && listed;
  },
  /** Every published version, for the earlier-version picker — see `lib/rollback`. */
  packument: async (): Promise<NpmPackument> => {
    const res = await fetch(NPM_PACKUMENT_URL, {
      credentials: "omit",
      // The abbreviated form npm itself installs from: versions and their
      // deprecation, without every release's readme.
      headers: { Accept: "application/vnd.npm.install-v1+json" },
    });
    if (!res.ok) throw new ApiError(`npm registry: ${res.status}`, res.status, null);
    return (await res.json()) as NpmPackument;
  },
};

// `companiesListQueryOptions` lives in ./companies-query so that its call
// to companiesApi.list() crosses a module boundary and stays mockable.
