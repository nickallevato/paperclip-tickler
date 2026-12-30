import { useInsertionEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TicklerErrorBoundary } from "./components/TicklerErrorBoundary";
import { TicklerMark } from "./components/TicklerMark";
import { useTicklerToolbarBadge } from "./components/useTicklerToolbarBadge";
import { buildCompanyPath, useCompanyArrivalWatch, useHostNavigate, useOptionalCompany } from "./host/shims";
import { toolbarBadgeLabel } from "./lib/toolbar-badge";
import { ensureToolbarStyles } from "./toolbar-styles";

/**
 * Global toolbar entry point for Tickler.
 *
 * Renders in the host's `globalToolbarButton` zone — the BreadcrumbBar, which
 * Layout mounts above every page (Layout.tsx). That puts Tickler in persistent
 * chrome rather than inside a company's sidebar navigation, which matches what
 * it is: a view across all companies, not one company's page.
 *
 * The host lays this zone out as `flex items-center gap-1` with no item
 * wrapper, so this renders its own compact button rather than bare content
 * (unlike the sidebarPanel zone, which supplies a bordered card frame).
 *
 * It carries the Today count (PLI-367) — shown as the ticklet on its mark
 * (PLI-442), spelled out in its label — so it owns a query cache of its own:
 * the page's lives inside the page, and this is mounted outside it.
 *
 * It also owns its styles (PLI-427): the page sheet is not injected until
 * `TicklerPage` mounts, so the button draws from `toolbar-styles.ts`, keyed on
 * the `data-tickler-*` attributes below rather than on utility classes.
 */
export function TicklerToolbarButton(props: TicklerToolbarButtonProps) {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: false, retry: 1 },
    },
  }));
  useInsertionEffect(ensureToolbarStyles, []);
  // The host draws this on every page, so a throw here would put "Tickler:
  // failed to render" in everyone's toolbar; a warning glyph is enough.
  return (
    <QueryClientProvider client={client}>
      <TicklerErrorBoundary area="Toolbar button" variant="chip">
        <TicklerToolbarLink {...props} />
      </TicklerErrorBoundary>
    </QueryClientProvider>
  );
}

type TicklerToolbarButtonProps = { context?: { companyPrefix?: string | null } };

function TicklerToolbarLink({ context }: TicklerToolbarButtonProps) {
  const nav = useHostNavigate();
  useCompanyArrivalWatch();
  const company = useOptionalCompany();
  const prefix = context?.companyPrefix ?? company?.companyPrefix ?? null;
  const href = buildCompanyPath(prefix, "tickler");
  const { count } = useTicklerToolbarBadge();
  const label = toolbarBadgeLabel(count);
  const waiting = count != null && count.today > 0;

  return (
    <a
      href={href}
      onClick={(event) => {
        // Tickler always lives under the current company prefix, so this is a
        // same-company hop: a normal SPA transition, no document reload.
        if (event.defaultPrevented) return;
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        nav.navigate(href);
      }}
      title={label}
      aria-label={label}
      data-tickler-toolbar=""
    >
      {/* The ticklet is the badge (PLI-442): it stands up out of the folder
          when something arrived today. The link's label carries the count,
          and the overdue count with it. */}
      <TicklerMark waiting={waiting} />
      <span data-tickler-toolbar-label="">Tickler</span>
    </a>
  );
}
