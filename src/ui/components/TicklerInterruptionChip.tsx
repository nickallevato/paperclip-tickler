import { Gavel } from "lucide-react";
import { cn } from "../host/util";
import type { TicklerInterruptionClass } from "../lib/interruption";

const MICRO = "text-[length:var(--tickler-fs-micro,11px)] leading-[1.45]";

/**
 * A task's interruption, in a few words. Work stopped until you act gets a
 * chip in the waiting colour; the host retrying on its own (or having given
 * up) is plain muted text, because there is nothing for you to do here — the
 * recovery actions are on the task page.
 *
 * Work that is only waiting on your answer or approval is not broken, so it
 * gets the Decision pill instead: filled, in the decide violet rather than
 * the waiting ochre, with the gavel the decision kind already wears
 * elsewhere on the board.
 */
export function TicklerInterruptionChip({
  interruption,
  className,
}: {
  interruption: TicklerInterruptionClass;
  className?: string;
}) {
  const loud = interruption.kind === "needs_you";
  const decision = interruption.kind === "needs_you" ? interruption.decision : undefined;
  return (
    <span
      data-interruption={interruption.kind}
      data-decision={decision}
      title={interruption.title}
      className={cn(
        "shrink-0 whitespace-nowrap",
        MICRO,
        decision
          ? "inline-flex items-center gap-1 rounded-full border border-tickler-decide/50 bg-tickler-decide/15 px-1.5 font-medium text-tickler-decide"
          : loud
            ? "rounded-full border border-tickler-wait/40 px-1.5 font-medium text-tickler-wait"
            : "text-muted-foreground",
        className,
      )}
    >
      {decision && <Gavel aria-hidden className="h-3 w-3 shrink-0" />}
      {interruption.chip}
    </span>
  );
}
