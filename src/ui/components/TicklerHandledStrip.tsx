import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { CompanyPatternIcon } from "../host/ui-kit";
import { cn } from "../host/util";
import { relativeTimeLabel } from "../lib/tickler";
import {
  handledCountLabel,
  readHandledOpen,
  TICKLER_HANDLED_OPEN_STORAGE_KEY,
  type TicklerHandled,
  type TicklerHandledTone,
} from "../lib/handled";
import { TicklerLink } from "./TicklerLink";

const MICRO = "text-[length:var(--tickler-fs-micro,11px)] leading-[1.45]";
const BODY = "text-[length:var(--tickler-fs-body,14px)] leading-[1.45]";

const TONE_CLASS: Record<TicklerHandledTone, string> = {
  forward: "text-tickler-ok",
  back: "text-tickler-wait",
  away: "text-muted-foreground",
};

function readOpen(): boolean {
  try {
    return readHandledOpen(localStorage.getItem(TICKLER_HANDLED_OPEN_STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * "Handled this week" (PLI-404): a folded line at the foot of Needs you, with
 * what you decided in the last seven days under it — what it was, what you
 * did, in which org, and when.
 *
 * Folded by default: the queue above is the work, and this is the receipt for
 * it. The count in the header is the glance; opening it is the detail. The
 * choice is kept per browser.
 */
export function TicklerHandledStrip({ handled, nowMs }: { handled: TicklerHandled; nowMs: number }) {
  const [open, setOpen] = useState(readOpen);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(TICKLER_HANDLED_OPEN_STORAGE_KEY, String(next));
    } catch {
      // storage unavailable (private mode) — the fold still applies for this session
    }
  };
  const count = handledCountLabel(handled);
  return (
    <section data-tickler-handled data-open={open} aria-label="Handled this week" className="border-t">
      <button
        type="button"
        aria-expanded={open}
        title={open ? "Collapse Handled this week" : "Expand Handled this week"}
        onClick={toggle}
        className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-muted/30", MICRO)}
      >
        {open ? (
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
        )}
        <span className="font-semibold uppercase tracking-(--tracking-label) text-muted-foreground">
          Handled this week
        </span>
        <span data-handled-count className="tabular-nums text-muted-foreground">
          · {count}
        </span>
      </button>
      {open &&
        (handled.rows.length === 0 ? (
          <p className={cn("px-3 pb-2 text-muted-foreground", MICRO)}>Nothing decided in the last seven days.</p>
        ) : (
          <ul className="flex max-h-64 flex-col overflow-y-auto pb-1">
            {handled.rows.map((row) => (
              <li key={row.key} data-handled-row={row.item.id} className={cn("flex items-center", BODY)}>
                <TicklerLink
                  to={row.href}
                  companyId={row.company.id}
                  className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1 hover:bg-muted/30"
                  title={`${row.identifier ? `${row.identifier} · ` : ""}${row.title} · ${row.outcome} · ${row.company.name}`}
                >
                  <CompanyPatternIcon
                    companyName={row.company.name}
                    logoUrl={row.company.logoUrl}
                    className="size-4 shrink-0 rounded text-[7px]"
                  />
                  {row.identifier && (
                    <span className={cn("shrink-0 font-mono font-medium text-foreground", MICRO)}>{row.identifier}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.title}</span>
                  <span
                    data-handled-outcome={row.tone}
                    className={cn("max-w-[40%] shrink-0 truncate", MICRO, TONE_CLASS[row.tone])}
                  >
                    {row.outcome}
                  </span>
                  <span className={cn("hidden shrink-0 text-muted-foreground @[36rem]:inline", MICRO)}>
                    {row.company.name}
                  </span>
                  <span className={cn("w-14 shrink-0 text-right tabular-nums text-muted-foreground", MICRO)}>
                    {relativeTimeLabel(new Date(row.atMs).toISOString(), nowMs)}
                  </span>
                </TicklerLink>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
