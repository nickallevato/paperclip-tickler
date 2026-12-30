import type { MouseEvent, ReactNode } from "react";
import { navigateAcrossCompanies, useHostNavigate, useOptionalCompany } from "../host/shims";

/**
 * Tickler deep link. `to` is always an already-company-prefixed path.
 *
 * Every plain click navigates in-app. A cross-company one goes through
 * `navigateAcrossCompanies`, which reloads the page if the host's chrome does
 * not follow the URL to the new company.
 *
 * Modifier clicks (ctrl/cmd/shift/middle) keep native new-tab behavior because
 * this stays a real anchor with a real href.
 */
export function TicklerLink({
  to,
  companyId,
  className,
  children,
  title,
  "aria-label": ariaLabel,
}: {
  to: string;
  companyId?: string;
  className?: string;
  children: ReactNode;
  title?: string;
  "aria-label"?: string;
}) {
  const nav = useHostNavigate();
  const company = useOptionalCompany();

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();

    if (companyId && company && company.selectedCompanyId !== companyId) {
      navigateAcrossCompanies(nav, to, companyId);
      return;
    }

    nav.navigate(to);
  };

  return (
    <a href={to} onClick={onClick} className={className} title={title} aria-label={ariaLabel}>
      {children}
    </a>
  );
}
