/**
 * Adapters from the host React contexts Tickler used to consume onto the plugin
 * SDK bridge.
 *
 * Plugin bundles cannot import the host's context modules, but the SDK exposes
 * equivalent capabilities. Keeping the original hook names and return shapes
 * here means the ported components stay close to verbatim.
 */
import { useCallback, useEffect, useMemo } from "react";
import {
  useHostContext,
  useHostNavigation,
  usePluginToast,
} from "@paperclipai/plugin-sdk/ui";

export type ToastTone = "info" | "success" | "warn" | "error";

export interface ToastInput {
  id?: string;
  dedupeKey?: string;
  title: string;
  body?: string;
  tone?: ToastTone;
  ttlMs?: number;
  action?: { label: string; href: string };
}

/**
 * Host `ToastTone` and SDK `PluginToastTone` are currently the same four
 * values, so this is the identity mapping. It exists as a named seam (with a
 * test) so that if either vocabulary changes, the break surfaces here rather
 * than as silently untoned toasts.
 */
export function mapToneToPluginTone(tone: ToastTone | undefined): ToastTone {
  return tone ?? "info";
}

/** Mirrors the host's `useToastActions()` surface — Tickler only uses pushToast. */
export function useToastActions() {
  const toast = usePluginToast();

  const pushToast = useCallback(
    (input: ToastInput): string | null =>
      toast({
        ...(input.id === undefined ? {} : { id: input.id }),
        ...(input.dedupeKey === undefined ? {} : { dedupeKey: input.dedupeKey }),
        title: input.title,
        ...(input.body === undefined ? {} : { body: input.body }),
        tone: mapToneToPluginTone(input.tone),
        ...(input.ttlMs === undefined ? {} : { ttlMs: input.ttlMs }),
        ...(input.action === undefined ? {} : { action: input.action }),
      }),
    [toast],
  );

  return { pushToast };
}

export type OptionalCompany = {
  selectedCompanyId: string | null;
  companyPrefix: string | null;
} | null;

/**
 * Mirrors the host's `useOptionalCompany()` — the read half only.
 *
 * The host's version also exposes `setSelectedCompanyId`, which plugin UI
 * cannot reach. Nothing needs it: the only caller was TicklerLink's company-flip
 * workaround, and cross-company navigation now goes through
 * `navigateAcrossCompanies`, which lets the host follow the URL.
 *
 * On a plugin page the host context always carries the company whose prefix is
 * in the URL, so this is non-null in practice; the optional shape is kept so
 * ported call sites need no change.
 */
export function useOptionalCompany(): OptionalCompany {
  const host = useHostContext();
  return useMemo(
    () => (host.companyId
      ? { selectedCompanyId: host.companyId, companyPrefix: host.companyPrefix }
      : null),
    [host.companyId, host.companyPrefix],
  );
}

/**
 * Mirrors the host's `useBreadcrumbs()`.
 *
 * The host owns breadcrumbs for plugin pages and already renders the plugin's
 * display name, so Tickler's own `setBreadcrumbs` call becomes a no-op rather
 * than fighting host chrome for the same slot.
 */
export function useBreadcrumbs() {
  const setBreadcrumbs = useCallback((_crumbs: { label: string; href?: string }[]) => {
    // Intentionally empty — see doc comment.
  }, []);
  return { setBreadcrumbs };
}

export type NewIssueDefaults = {
  companyId?: string;
  /** Required to build the destination URL; the host takes only companyId. */
  companyPrefix?: string | null;
};

/**
 * Mirrors the host's `useDialogActions()` — the one action Tickler uses.
 *
 * The host's `openNewIssue` flips React state on a dialog that lives in
 * DialogContext, which plugin UI cannot reach, and there is no URL that opens
 * it. So instead of a button that silently does nothing, this navigates to the
 * target company's issues page, where the ticket can be created.
 *
 * Panes are cross-company by nature, so this reuses TicklerLink's rule for a
 * different company: `navigateAcrossCompanies`.
 */
export function useDialogActions() {
  const nav = useHostNavigation();
  const company = useOptionalCompany();

  const openNewIssue = useCallback(
    (defaults: NewIssueDefaults = {}) => {
      const prefix = defaults.companyPrefix ?? company?.companyPrefix ?? null;
      const target = buildCompanyPath(prefix, "issues");

      if (defaults.companyId && company && company.selectedCompanyId !== defaults.companyId) {
        navigateAcrossCompanies(nav, target, defaults.companyId);
        return;
      }
      nav.navigate(target);
    },
    [company, nav],
  );

  return { openNewIssue };
}

export function buildCompanyPath(prefix: string | null | undefined, path: string): string {
  const cleaned = path.replace(/^\/+/, "");
  return prefix ? `/${prefix}/${cleaned}` : `/${cleaned}`;
}

/**
 * Only same-origin, root-relative paths may be handed to the browser. Paths
 * are built from server data (attention `subject.href`, issue identifiers),
 * so a malformed or hostile value must not become an off-site redirect.
 */
export function isSafeLocalPath(to: string): boolean {
  return /^\/(?![\/\\])/.test(to) && !/[\u0000-\u001f]/.test(to);
}

export function hardNavigate(to: string): void {
  if (!isSafeLocalPath(to)) return;
  window.location.assign(to);
}

/** The company the host's chrome is showing, as the toolbar button last saw it. */
let shownCompanyId: string | null = null;
let arrivalWatchers = 0;

/**
 * How long the host gets to follow the URL before the page is reloaded. The
 * host loads its pages lazily and keeps the old one up until the new one is
 * ready, so this has to outlast a first visit on a slow connection.
 */
export const COMPANY_ARRIVAL_MS = 3_000;

/**
 * Reports which company the host is showing. Called by the toolbar button,
 * which the host keeps mounted on every page, so it outlives the Tickler page
 * a cross-company link navigates away from.
 */
export function useCompanyArrivalWatch(): void {
  const { companyId } = useHostContext();
  useEffect(() => {
    shownCompanyId = companyId;
  }, [companyId]);
  useEffect(() => {
    arrivalWatchers += 1;
    return () => {
      arrivalWatchers -= 1;
    };
  }, []);
}

/**
 * Navigate to a path under another company, in-app where the host allows it.
 *
 * A host that treats every plugin path as belonging to the current company
 * resolves `/OTHER/issues` to `/ACME/OTHER/issues`; there the only way across is
 * a full document load.
 *
 * The host normally selects the company in the URL. Some versions stop doing
 * that once the reader has used the company switcher
 * (`shouldSyncCompanySelectionFromRoute` returns false while the selection
 * source is "manual"), which would leave the sidebar on the old company. So the
 * arrival is checked: if the chrome has not followed, the page reloads, which
 * always restores it. With nothing mounted to do the checking, it is a full
 * document load from the start.
 */
export function navigateAcrossCompanies(
  nav: { navigate: (to: string) => void; resolveHref: (to: string) => string },
  to: string,
  companyId: string,
): void {
  if (!isSafeLocalPath(to)) return;
  if (arrivalWatchers === 0 || nav.resolveHref(to) !== to) {
    hardNavigate(to);
    return;
  }
  const prefix = to.split("/")[1];
  nav.navigate(to);
  window.setTimeout(() => {
    // Gone somewhere else since: that navigation is not this one's to correct.
    if (window.location.pathname.split("/")[1] !== prefix) return;
    if (shownCompanyId !== companyId) window.location.reload();
  }, COMPANY_ARRIVAL_MS);
}

/** Same-company navigation stays a normal SPA transition via the host router. */
export function useHostNavigate() {
  return useHostNavigation();
}
