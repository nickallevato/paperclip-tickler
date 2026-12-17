import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import type { AttentionItem } from "@paperclipai/shared";
import { attentionApi } from "../host/api";
import { useToastActions } from "../host/shims";
import { Button } from "../host/ui-kit";
import { cn } from "../host/util";

const MICRO = "text-[length:var(--tickler-fs-micro,11px)] leading-[1.45]";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Please try again.";
}

/**
 * Claim on an Unassigned row (Paperclip v2026.1214.0+): the item becomes
 * yours, so it leaves the Unassigned group for the lanes and starts counting
 * in Need-you once the feed refreshes. It does not answer anything — the
 * row's own actions still do that, claimed or not.
 */
export function TicklerClaimButton({
  companyId,
  item,
  onClaimed,
}: {
  companyId: string;
  item: Pick<AttentionItem, "sourceKind" | "subject">;
  onClaimed: () => void;
}) {
  const { pushToast } = useToastActions();
  const claim = useMutation({
    mutationFn: () => attentionApi.claim(companyId, item.sourceKind, item.subject.id),
    onSuccess: () => {
      pushToast({ title: "Claimed", body: "It is yours now, and counts in Need-you.", tone: "success" });
      onClaimed();
    },
    onError: (error) => {
      pushToast({ title: "Could not claim", body: errorMessage(error), tone: "error" });
      // Someone else may have claimed it first (409); refresh so the row moves.
      onClaimed();
    },
  });
  return (
    <Button
      size="sm"
      variant="outline"
      data-queue-claim
      className={cn("h-6 whitespace-nowrap px-2", MICRO)}
      disabled={claim.isPending}
      title="Make this yours. Nobody else will see it in Unassigned."
      onClick={() => claim.mutate()}
    >
      {claim.isPending && <Loader2 className="mr-1 h-3 w-3 shrink-0 animate-spin" />}
      Claim
    </Button>
  );
}
