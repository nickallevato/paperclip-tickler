// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Company } from "@paperclipai/shared";
import { ApiError } from "../host/api";
import { TICKLER_HANDLED_OPEN_STORAGE_KEY, type TicklerDecisionHistoryItem } from "../lib/handled";
import { TicklerHandledStrip } from "./TicklerHandledStrip";
import { useTicklerHandled } from "./useTicklerHandled";

const mockAttentionApi = vi.hoisted(() => ({ list: vi.fn(), history: vi.fn() }));
const mockAuthApi = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("../host/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../host/api")>()),
  attentionApi: mockAttentionApi,
  authApi: mockAuthApi,
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.now();
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const acme = { id: "c1", name: "Acme", issuePrefix: "ACM" } as never as Company;
const globex = { id: "c2", name: "Globex", issuePrefix: "GLO" } as never as Company;

function item(id: string, overrides: Partial<TicklerDecisionHistoryItem> = {}): TicklerDecisionHistoryItem {
  return {
    id,
    sourceKind: "issue_thread_interaction",
    sourceId: id,
    issueId: "i1",
    issueIdentifier: "ACM-12",
    issueTitle: "Ship the thing",
    title: "Ship the thing",
    outcome: "accepted",
    label: "Approved",
    action: { outcome: "approved", detail: null },
    resolvedAt: ago(2),
    resolvedByUserId: "me",
    href: `/ACM/issues/ACM-12#interaction-${id}`,
    ...overrides,
  };
}

/** The board's wiring, without the board: drawn only once some org has answered. */
function Harness({ companies }: { companies: Company[] }) {
  const handled = useTicklerHandled(companies, NOW);
  return <div data-testid="slot">{handled.available ? <TicklerHandledStrip handled={handled} nowMs={NOW} /> : null}</div>;
}

describe("Handled this week", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    localStorage.clear();
    mockAuthApi.getSession.mockResolvedValue({ user: { id: "me" }, session: { userId: "me" } });
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
    vi.clearAllMocks();
  });

  async function render(companies: Company[]) {
    const queryClient = new QueryClient();
    root = createRoot(container);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <Harness companies={companies} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    // Session, then the history fan-out and its pages: a few turns of the loop.
    for (let turn = 0; turn < 5; turn++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
  }

  it("disappears without a word on a host that has no decision history", async () => {
    mockAttentionApi.history.mockRejectedValue(new ApiError("Not found", 404, null));
    await render([acme, globex]);
    expect(mockAttentionApi.history).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[data-tickler-handled]")).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("asks each org for its week of 'mine' and counts only what you decided", async () => {
    mockAttentionApi.history.mockImplementation(async (companyId: string) =>
      companyId === "c1"
        ? {
            items: [item("a"), item("b", { resolvedByUserId: "riley" }), item("c", { resolvedAt: ago(30) })],
            nextCursor: null,
          }
        : { items: [], nextCursor: null },
    );
    await render([acme, globex]);
    const [companyId, params] = mockAttentionApi.history.mock.calls[0]!;
    expect(companyId).toBe("c1");
    expect(params).toMatchObject({ scope: "mine", limit: 100 });
    expect(Date.parse(params.since)).toBeCloseTo(Date.now() - 7 * 86_400_000, -4);
    expect(container.querySelector("[data-handled-count]")?.textContent).toBe("· 2");
    expect(container.textContent).toContain("Handled this week");
    // Folded by default: the count, not the rows.
    expect(container.querySelector("[data-handled-row]")).toBeNull();
  });

  it("stays up when one org is on an older host and another answers", async () => {
    mockAttentionApi.history.mockImplementation(async (companyId: string) => {
      if (companyId === "c1") throw new ApiError("Not found", 404, null);
      return { items: [item("g", { issueIdentifier: "GLO-3", href: "/GLO/issues/GLO-3" })], nextCursor: null };
    });
    await render([acme, globex]);
    expect(container.querySelector("[data-handled-count]")?.textContent).toBe("· 1");
  });

  it("follows the cursor until the week is covered", async () => {
    mockAttentionApi.history
      .mockResolvedValueOnce({ items: [item("p1")], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [item("p2")], nextCursor: null });
    await render([acme]);
    expect(mockAttentionApi.history).toHaveBeenCalledTimes(2);
    expect(mockAttentionApi.history.mock.calls[1]![1]).toMatchObject({ cursor: "next" });
    expect(container.querySelector("[data-handled-count]")?.textContent).toBe("· 2");
  });

  it("opens to rows that say what, what you did, where, and when — and remembers", async () => {
    mockAttentionApi.history.mockResolvedValue({
      items: [
        item("x", { action: { outcome: "decided", detail: "Partition by month" }, resolvedAt: ago(3) }),
        item("y", { action: { outcome: "changes_requested", detail: null }, resolvedAt: ago(26) }),
      ],
      nextCursor: null,
    });
    await render([acme]);
    const toggle = container.querySelector("[data-tickler-handled] button[aria-expanded]") as HTMLButtonElement;
    await act(async () => {
      toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const rows = Array.from(container.querySelectorAll("[data-handled-row]"));
    expect(rows.map((row) => row.getAttribute("data-handled-row"))).toEqual(["x", "y"]);
    expect(rows[0]!.textContent).toContain("ACM-12");
    expect(rows[0]!.textContent).toContain("Ship the thing");
    expect(rows[0]!.textContent).toContain("Decided: Partition by month");
    expect(rows[0]!.textContent).toContain("Acme");
    expect(rows[0]!.textContent).toContain("3h ago");
    expect(rows[0]!.querySelector("a")?.getAttribute("href")).toBe("/ACM/issues/ACM-12#interaction-x");
    expect(rows[1]!.querySelector("[data-handled-outcome]")?.getAttribute("data-handled-outcome")).toBe("back");
    expect(localStorage.getItem(TICKLER_HANDLED_OPEN_STORAGE_KEY)).toBe("true");
  });

  it("says so when the week is empty but the host answered", async () => {
    localStorage.setItem(TICKLER_HANDLED_OPEN_STORAGE_KEY, "true");
    mockAttentionApi.history.mockResolvedValue({ items: [], nextCursor: null });
    await render([acme]);
    expect(container.querySelector("[data-handled-count]")?.textContent).toBe("· 0");
    expect(container.textContent).toContain("Nothing decided in the last seven days.");
  });
});
