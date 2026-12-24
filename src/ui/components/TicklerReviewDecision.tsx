import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import type { AttentionItem } from "@paperclipai/shared";
import { authApi, issuesApi } from "../host/api";
import { useToastActions } from "../host/shims";
import { Button, Dialog, DialogContent, DialogTrigger, Textarea } from "../host/ui-kit";
import { cn, queryKeys } from "../host/util";
import { releaseStrandedPointerEvents } from "../lib/drafts";
import {
  buildReviewDecisionUpdate,
  isReviewFenceConflict,
  pendingReviewStageForViewer,
  type ReviewDecision,
} from "../lib/review-decision";
import { TicklerLink } from "./TicklerLink";

const MICRO = "text-[length:var(--tickler-fs-micro,11px)] leading-[1.45]";
const BODY = "text-[length:var(--tickler-fs-body,14px)] leading-[1.45]";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Please try again.";
}

/**
 * Decide a review row from the rail (Paperclip v2026.1221.0+). The row only
 * knows the issue is in review; whether *you* are the reviewer on a stage the
 * host can fence is in the issue itself, so the dialog fetches it on open and
 * falls back to "decide on the task" when the answer is no. See
 * lib/review-decision for the rules and the request.
 */
export function TicklerReviewDecision({
  item,
  href,
  companyId,
  headline,
  onActed,
}: {
  item: AttentionItem;
  /** The task, for the fallback link. */
  href: string;
  companyId: string;
  headline?: string;
  onActed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const issueId = item.subject.id;
  const issue = useQuery({
    queryKey: ["tickler", "review-issue", issueId],
    queryFn: () => issuesApi.get(issueId),
    enabled: open,
    // A decision is made against what the stage is now, not a minute ago.
    staleTime: 0,
  });
  const session = useQuery({
    queryKey: queryKeys.auth.session,
    queryFn: () => authApi.getSession(),
    retry: false,
  });
  const viewerId = session.data?.user?.id ?? session.data?.session?.userId ?? null;
  const stage = pendingReviewStageForViewer(issue.data, viewerId);
  const title = headline?.trim() || item.subject.title?.trim() || "Review";
  // Answering resolves the row this dialog was opened from; see
  // InteractionFormPopover for why the pointer lock must be released.
  useEffect(() => () => void releaseStrandedPointerEvents(), []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className={cn("h-6 px-2 font-medium", MICRO)} aria-label="Decide">
          Decide
        </Button>
      </DialogTrigger>
      <DialogContent title={title} description={stage?.stageType === "approval" ? "Approval required" : "Review required"}>
        {issue.isLoading && (
          <p className={cn("flex items-center gap-2 text-muted-foreground", MICRO)}>
            <Loader2 className="h-3 w-3 animate-spin" /> loading…
          </p>
        )}
        {issue.isError && (
          <p className={cn("text-tickler-alarm", MICRO)}>Could not load: {errorMessage(issue.error)}</p>
        )}
        {issue.isSuccess && !stage && (
          <p data-review-fallback className={cn("text-muted-foreground", MICRO)}>
            Nothing here for you to decide.{" "}
            <TicklerLink to={href} companyId={companyId} className="underline hover:text-foreground">
              Open the task
            </TicklerLink>{" "}
            to see where the review stands.
          </p>
        )}
        {stage && issue.data && (
          <ReviewDecisionForm
            key={`${stage.stageId}:${stage.stageAttemptId ?? ""}`}
            issueId={issue.data.id}
            stage={stage}
            onDone={() => {
              setOpen(false);
              onActed();
            }}
            onMovedOn={() => {
              void issue.refetch();
              onActed();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReviewDecisionForm({
  issueId,
  stage,
  onDone,
  onMovedOn,
}: {
  issueId: string;
  stage: NonNullable<ReturnType<typeof pendingReviewStageForViewer>>;
  onDone: () => void;
  onMovedOn: () => void;
}) {
  const noteId = useId();
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [movedOn, setMovedOn] = useState(false);
  // The button disables on the next render; a second click before then must
  // still send nothing.
  const inFlight = useRef(false);
  const decide = useMutation({
    mutationFn: (decision: ReviewDecision) => issuesApi.update(issueId, { ...buildReviewDecisionUpdate(stage, decision, note) }),
    onSuccess: (_issue, decision) => {
      pushToast({
        title: decision === "approve" ? "Approved" : "Changes requested",
        body: "Your note is on the task.",
        tone: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["tickler", "review-issue", issueId] });
      onDone();
    },
    onError: (error) => {
      inFlight.current = false;
      if (isReviewFenceConflict(error)) {
        setMovedOn(true);
        onMovedOn();
        return;
      }
      pushToast({ title: "Decision failed", body: errorMessage(error), tone: "error" });
    },
  });
  const noteEmpty = note.trim().length === 0;
  const locked = decide.isPending || movedOn;
  const send = (decision: ReviewDecision) => {
    if (noteEmpty || inFlight.current || movedOn) return;
    inFlight.current = true;
    decide.mutate(decision);
  };

  if (movedOn)
    return (
      <p role="status" data-review-moved-on className={cn("text-muted-foreground", BODY)}>
        This review moved on. Nothing was recorded.
      </p>
    );

  return (
    <div className="flex flex-col gap-2">
      <p className={cn("text-muted-foreground", MICRO)}>
        {stage.canRequestChanges
          ? "Add a decision note to approve or request changes."
          : "Add a decision note to approve."}
      </p>
      <label htmlFor={noteId} className="sr-only">
        Decision note
      </label>
      <Textarea
        id={noteId}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Add your decision note…"
        className={cn("min-h-16", BODY)}
        data-review-note
        disabled={locked}
      />
      <div className="flex justify-end gap-2">
        {stage.canRequestChanges && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={locked || noteEmpty}
            title={noteEmpty ? "Add a decision note to request changes" : undefined}
            onClick={() => send("request_changes")}
            data-review-request-changes
          >
            {decide.isPending && decide.variables === "request_changes" && (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            )}
            Request changes
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={locked || noteEmpty}
          title={noteEmpty ? "Add a decision note to approve" : undefined}
          onClick={() => send("approve")}
          data-review-approve
        >
          {decide.isPending && decide.variables === "approve" && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
          Approve
        </Button>
      </div>
    </div>
  );
}
