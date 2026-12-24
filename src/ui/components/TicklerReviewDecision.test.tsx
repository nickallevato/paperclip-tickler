// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { AttentionItem, Company } from "@paperclipai/shared";
import { deriveQueueItems } from "../lib/queue";
import { ApiError } from "../host/api";
import { TicklerQueueItemRow } from "./TicklerQueue";
import { TicklerReviewDecision } from "./TicklerReviewDecision";

const mockIssuesApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }));
const mockAuthApi = vi.hoisted(() => ({ getSession: vi.fn() }));
const pushToast = vi.hoisted(() => vi.fn());
vi.mock("../host/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../host/api")>()),
  issuesApi: mockIssuesApi,
  authApi: mockAuthApi,
}));
vi.mock("../host/shims", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../host/shims")>()),
  useToastActions: () => ({ pushToast }),
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const item = {
  id: "review:i-1",
  sourceKind: "review",
  subject: { kind: "issue", id: "i-1", title: "Ship 0.27.0", metadata: {} },
} as never as AttentionItem;

const reviewIssue = (stateExtra: Record<string, unknown> = {}) => ({
  id: "i-1",
  status: "in_review",
  executionState: {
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
    ...stateExtra,
  },
});

let container: HTMLDivElement;
let root: Root;
let onActed: ReturnType<typeof vi.fn<() => void>>;

const dialog = () => document.querySelector('[data-slot="dialog-content"]') as HTMLElement;
const q = <T extends Element>(selector: string) => dialog()?.querySelector(selector) as T | null;
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function type(element: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function open() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TicklerReviewDecision item={item} href="/PLI/issues/PLI-1" companyId="c1" onActed={onActed} />
      </QueryClientProvider>,
    );
  });
  await act(async () => (container.querySelector('[aria-label="Decide"]') as HTMLButtonElement).click());
  await flush();
}

beforeEach(() => {
  mockIssuesApi.get.mockReset();
  mockIssuesApi.update.mockReset();
  mockAuthApi.getSession.mockResolvedValue({ user: { id: "me" } });
  pushToast.mockReset();
  onActed = vi.fn<() => void>();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("review decision", () => {
  it("needs a note for Approve as well as Request changes", async () => {
    mockIssuesApi.get.mockResolvedValue(reviewIssue());
    await open();
    expect(q<HTMLButtonElement>("[data-review-approve]")?.disabled).toBe(true);
    expect(q<HTMLButtonElement>("[data-review-request-changes]")?.disabled).toBe(true);
    await type(q<HTMLTextAreaElement>("[data-review-note]")!, "   ");
    expect(q<HTMLButtonElement>("[data-review-approve]")?.disabled).toBe(true);
    await type(q<HTMLTextAreaElement>("[data-review-note]")!, "Looks good");
    expect(q<HTMLButtonElement>("[data-review-approve]")?.disabled).toBe(false);
    expect(q<HTMLButtonElement>("[data-review-request-changes]")?.disabled).toBe(false);
  });

  it("approves with one fenced PATCH, even on a double click", async () => {
    mockIssuesApi.get.mockResolvedValue(reviewIssue());
    mockIssuesApi.update.mockResolvedValue({});
    await open();
    await type(q<HTMLTextAreaElement>("[data-review-note]")!, " Ship it ");
    const approve = q<HTMLButtonElement>("[data-review-approve]")!;
    await act(async () => {
      approve.click();
      approve.click();
    });
    await flush();
    expect(mockIssuesApi.update).toHaveBeenCalledTimes(1);
    expect(mockIssuesApi.update).toHaveBeenCalledWith("i-1", {
      status: "done",
      comment: "Ship it",
      expectedExecutionStageId: "stage-1",
      expectedExecutionStageAttemptId: "attempt-1",
    });
    expect(onActed).toHaveBeenCalled();
    expect(pushToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Approved", tone: "success" }));
  });

  it("requests changes as in_progress", async () => {
    mockIssuesApi.get.mockResolvedValue(reviewIssue());
    mockIssuesApi.update.mockResolvedValue({});
    await open();
    await type(q<HTMLTextAreaElement>("[data-review-note]")!, "Fix the copy");
    await act(async () => q<HTMLButtonElement>("[data-review-request-changes]")!.click());
    await flush();
    expect(mockIssuesApi.update).toHaveBeenCalledWith("i-1", expect.objectContaining({ status: "in_progress", comment: "Fix the copy" }));
  });

  it("offers no Request changes when there is nobody to return the work to", async () => {
    mockIssuesApi.get.mockResolvedValue(reviewIssue({ returnAssignee: null }));
    await open();
    expect(q("[data-review-approve]")).not.toBeNull();
    expect(q("[data-review-request-changes]")).toBeNull();
  });

  it.each(["execution_stage_changed", "execution_stage_participant_mismatch"])(
    "on a %s conflict says the review moved on and never retries",
    async (code) => {
      mockIssuesApi.get.mockResolvedValue(reviewIssue());
      mockIssuesApi.update.mockRejectedValue(new ApiError("changed", 409, { error: "changed", code, details: { code } }));
      await open();
      await type(q<HTMLTextAreaElement>("[data-review-note]")!, "ok");
      await act(async () => q<HTMLButtonElement>("[data-review-approve]")!.click());
      await flush();
      expect(mockIssuesApi.update).toHaveBeenCalledTimes(1);
      expect(q("[data-review-moved-on]")?.textContent).toContain("This review moved on");
      expect(onActed).toHaveBeenCalled();
      // Refetched so the dialog shows where the review is now.
      expect(mockIssuesApi.get.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(pushToast).not.toHaveBeenCalledWith(expect.objectContaining({ tone: "error" }));
    },
  );

  it("toasts any other failure and lets you try again", async () => {
    mockIssuesApi.get.mockResolvedValue(reviewIssue());
    mockIssuesApi.update.mockRejectedValue(new ApiError("boom", 500, null));
    await open();
    await type(q<HTMLTextAreaElement>("[data-review-note]")!, "ok");
    await act(async () => q<HTMLButtonElement>("[data-review-approve]")!.click());
    await flush();
    expect(pushToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Decision failed", tone: "error" }));
    expect(q<HTMLButtonElement>("[data-review-approve]")?.disabled).toBe(false);
  });

  it("falls back to the task when you are not the reviewer", async () => {
    mockIssuesApi.get.mockResolvedValue(reviewIssue({ currentParticipant: { type: "user", userId: "them" } }));
    await open();
    expect(q("[data-review-approve]")).toBeNull();
    expect(q("[data-review-fallback]")?.querySelector("a")?.getAttribute("href")).toContain("PLI-1");
  });

  it("falls back to the task on an older host that cannot fence", async () => {
    const old = reviewIssue();
    delete (old.executionState as Record<string, unknown>).currentStageAttemptId;
    mockIssuesApi.get.mockResolvedValue(old);
    await open();
    expect(q("[data-review-approve]")).toBeNull();
    expect(q("[data-review-fallback]")).not.toBeNull();
  });
});

describe("review rows in the queue", () => {
  const acme = { id: "c1", name: "Acme", issuePrefix: "ACM", status: "active" } as never as Company;
  const row = (extra: Record<string, unknown>, metadata: Record<string, unknown> = {}) =>
    deriveQueueItems({
      companyId: "c1",
      approvals: [],
      agents: [],
      routines: [],
      nowMs: Date.now(),
      attention: {
        items: [
          {
            id: "review:i-1",
            severity: "medium",
            sourceKind: "review",
            activityAt: new Date().toISOString(),
            dismissal: null,
            subject: { kind: "issue", id: "i-1", title: "Ship 0.27.0", identifier: "ACM-9", href: "/ACM/issues/ACM-9", metadata },
            whyNow: "Issue is in review and the current execution participant is a user.",
            detail: null,
            ...extra,
          },
        ],
      },
    } as never)[0]!;

  async function renderRow(item: ReturnType<typeof row>) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <TicklerQueueItemRow item={item} company={acme} nowMs={Date.now()} onActed={() => {}} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  it("offers Decide on a review row, without fetching anything until it is opened", async () => {
    await renderRow(row({}));
    expect(container.querySelector('[aria-label="Decide"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Open thread"]')).not.toBeNull();
    expect(mockIssuesApi.get).not.toHaveBeenCalled();
  });

  it("keeps stalled and approval-covered reviews on Open", async () => {
    await renderRow(row({}, { reviewAttentionState: "stalled" }));
    expect(container.querySelector('[aria-label="Decide"]')).toBeNull();
    expect(container.textContent).toContain("Open");
    await renderRow(row({ obligationLeadId: "approval:approval:ap-1" }));
    expect(container.querySelector('[aria-label="Decide"]')).toBeNull();
  });
});
