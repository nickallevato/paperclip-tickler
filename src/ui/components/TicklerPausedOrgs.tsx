import { ExternalLink } from "lucide-react";
import type { Company } from "@paperclipai/shared";
import { CompanyPatternIcon } from "../host/ui-kit";
import { cn } from "../host/util";
import { pauseKind, type TicklerPauseKind } from "../lib/tickler";
import { TicklerLink } from "./TicklerLink";

const MICRO = "text-[length:var(--tickler-fs-micro,11px)] leading-[1.45]";
const BODY = "text-[length:var(--tickler-fs-body,14px)] leading-[1.45]";

const CHIP: Record<TicklerPauseKind, { label: string; className: string; title: string }> = {
  stopped: {
    label: "Stopped",
    className: "border-tickler-alarm/40 bg-tickler-alarm/10 text-tickler-alarm",
    title: "Emergency STOP. Agents in this org do not run until someone resumes it in Paperclip.",
  },
  budget: {
    label: "Budget paused",
    className: "border-tickler-wait/40 bg-tickler-wait/10 text-tickler-wait",
    title: "Paused by its budget. Agents in this org do not run until the budget allows it or someone resumes it.",
  },
  paused: {
    label: "Paused",
    className: "border-border bg-muted text-muted-foreground",
    title: "Paused in Paperclip. Agents in this org do not run until someone resumes it.",
  },
};

/** Paused orgs may carry when and why they were stopped (Paperclip's emergency STOP). */
type PausedCompany = Company & {
  pauseReason?: string | null;
  stopReason?: string | null;
  stoppedAt?: string | Date | null;
};

function formatStoppedAt(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * Paused orgs, one compact line each, under the board (PLI-425). An org under
 * emergency STOP, paused by its budget or paused by hand is still yours, so it
 * stays on the page with a chip saying why — but Tickler does not poll it and
 * counts nothing from it, because a paused org has no agents running to ask you
 * anything.
 */
export function TicklerPausedOrgs({ companies }: { companies: Company[] }) {
  if (companies.length === 0) return null;
  return (
    <section data-paused-orgs aria-label="Paused orgs" className="space-y-1.5">
      <h2 className={cn(MICRO, "font-semibold uppercase tracking-(--tracking-label) text-muted-foreground")}>
        Paused · not loaded
      </h2>
      <ul className="flex flex-col gap-1">
        {(companies as PausedCompany[]).map((company) => {
          const kind = pauseKind(company.pauseReason);
          const chip = CHIP[kind];
          const when = formatStoppedAt(company.stoppedAt);
          const detail = [company.stopReason?.trim() || null, when ? `since ${when}` : null].filter(Boolean).join(" · ");
          return (
            <li
              key={company.id}
              data-paused-org={company.id}
              data-pause-kind={kind}
              className="flex min-w-0 items-center gap-2 rounded-md border px-2 py-1"
            >
              <CompanyPatternIcon
                companyName={company.name}
                logoUrl={company.logoUrl}
                className="size-4 shrink-0 rounded text-(length:--text-nano)"
              />
              <span className={cn(BODY, "shrink-0 font-medium")}>{company.name}</span>
              <span
                data-pause-chip
                title={chip.title}
                className={cn(MICRO, "shrink-0 rounded-full border px-2 py-0.5 font-semibold", chip.className)}
              >
                {chip.label}
              </span>
              {detail && (
                <span className={cn(MICRO, "min-w-0 truncate text-muted-foreground")} title={detail}>
                  {detail}
                </span>
              )}
              <TicklerLink
                to={`/${company.issuePrefix}/dashboard`}
                companyId={company.id}
                title={`Open ${company.name}`}
                aria-label={`Open ${company.name}`}
                className="ml-auto shrink-0 rounded-md p-1 text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </TicklerLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
