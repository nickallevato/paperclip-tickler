import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { Company } from "@paperclipai/shared";
import { ApiError, attentionApi, authApi } from "../host/api";
import { queryKeys } from "../host/util";
import { TICKLER_FREEZE } from "../lib/tickler";
import {
  handledSince,
  isHandledUnsupportedStatus,
  mergeHandled,
  TICKLER_HANDLED_MAX_PAGES,
  TICKLER_HANDLED_PAGE_LIMIT,
  type TicklerDecisionHistoryItem,
  type TicklerHandled,
  type TicklerHandledEntry,
} from "../lib/handled";

interface OrgHistory {
  items: TicklerDecisionHistoryItem[];
  truncated: boolean;
}

/**
 * One org's week of "mine", newest first, following the cursor until the week
 * is covered or the page cap is reached. `since` is taken at fetch time, not
 * put in the query key, so every poll asks for the week ending now.
 */
async function fetchOrgHistory(companyId: string): Promise<OrgHistory> {
  const since = handledSince(Date.now());
  const items: TicklerDecisionHistoryItem[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < TICKLER_HANDLED_MAX_PAGES; page++) {
    const result = await attentionApi.history(companyId, {
      scope: "mine",
      since,
      limit: TICKLER_HANDLED_PAGE_LIMIT,
      cursor,
    });
    items.push(...(result.items ?? []));
    if (!result.nextCursor) return { items, truncated: false };
    cursor = result.nextCursor;
  }
  return { items, truncated: true };
}

const unsupported = (error: unknown) => error instanceof ApiError && isHandledUnsupportedStatus(error.status);

export interface TicklerHandledState extends TicklerHandled {
  /**
   * False until at least one org has answered. The strip is not drawn while
   * this is false — on a host without the route every org 404s and it never
   * becomes true, which is the quiet disappearance older hosts get.
   */
  available: boolean;
}

/**
 * The person's decisions this week, across every org on the board (PLI-404).
 *
 * Polled every five minutes: history moves when a person decides, which is
 * human time, and the person's own decisions from this page refetch it at
 * once through the company's `invalidate()` (see `queryKeys.tickler.handled`).
 * A route that is not there is not retried.
 */
export function useTicklerHandled(companies: Company[], nowMs: number): TicklerHandledState {
  // Same key as the HUD's own session read, so this is a cache hit.
  const { data: session } = useQuery({
    queryKey: queryKeys.auth.session,
    queryFn: () => authApi.getSession(),
    retry: false,
  });
  const userId = session?.user?.id ?? session?.session?.userId ?? null;
  const queries = useQueries({
    queries: companies.map((company) => ({
      queryKey: queryKeys.tickler.handled(company.id),
      queryFn: () => fetchOrgHistory(company.id),
      enabled: Boolean(userId),
      refetchInterval: TICKLER_FREEZE ? (false as const) : 5 * 60_000,
      staleTime: 4 * 60_000,
      retry: (failures: number, error: unknown) => !unsupported(error) && failures < 2,
    })),
  });
  const stamp = queries.map((query) => query.dataUpdatedAt).join(",");
  return useMemo(() => {
    const entries: TicklerHandledEntry[] = [];
    companies.forEach((company, index) => {
      const data = queries[index]?.data;
      // A failed refetch keeps the org's last answer; an org that never
      // answered (old host, no access) is simply not in the list.
      if (data) entries.push({ company, items: data.items, truncated: data.truncated });
    });
    return { ...mergeHandled(entries, userId, nowMs), available: entries.length > 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies, userId, nowMs, stamp]);
}
