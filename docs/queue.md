# The Queue

The queue — headed **Needs you** — is every item across every company that is
waiting on a human, in one list, in the order you should work it.

![The queue in its default grouping: Today, Unsorted, This week](screenshots/queue-by-decide.png)

## What lands in it

| Kind | Where it comes from |
| --- | --- |
| **Questions** | `ask_user_questions` interactions on an issue thread. |
| **Confirmations** | Other issue-thread interactions waiting on a response. |
| **Approvals** | Pending approvals. |
| **Heartbeats** | A CEO agent whose heartbeat is overdue. |
| **Interrupted** | A task whose work is stopped until you act — reconnect an account, choose a model, assign an agent, and so on (Paperclip v2026.1106.0+). Open takes you to the task, where the action is. A task that already has a question or approval here is not listed twice. |
| **Failed runs** | Failed runs and agent error alerts. |
| **Routines** | Schedules that stopped firing or whose last run failed. |
| **Blockers** | Blocker attention items. |
| **Other** | Anything else in the attention feed. |

Dismissed attention items are not shown. Approvals appear once, not twice, even
though the attention feed also emits an item for each of them.

## For you, Unassigned and Company

On Paperclip v2026.1214.0 or later, every item in the attention feed says who
it is for, and the queue follows it the way Paperclip's Decisions page does:

- **For you** — addressed to you. These fill the lanes above and are all that
  **Need-you** and the toolbar count, so Tickler shows the same number as
  Paperclip's sidebar badge.
- **Unassigned** — nobody owns it yet. Listed in a folded **Unassigned** group
  under the lanes, and not counted. An agent's question there has a **Claim**
  button: it makes the question yours, so it moves up into the lanes and
  starts counting. Claiming does not answer anything; you can also answer
  without claiming.
- **Company** — company-wide alerts such as an agent whose login expired.
  Listed in a folded **Company** group, and not counted. They still turn an
  org's health dot red and still raise alerts.

Items addressed to somebody else are not in the queue at all. On an older
Paperclip the feed says nothing about audience, and every item is yours, as
before.

## Decide by

By default the queue groups by **when you said you'd decide** — Paperclip's
decision triage, the same *decide by* and *snooze* its own Decisions page
sets. A day chosen in Tickler is the day Paperclip shows, and the other way
round.

- **Today** — due today, or overdue. An item whose date has passed says
  *overdue · was due …* in brick. An overdue item turns the count on
  Tickler's button in the breadcrumb bar red; see
  [Toolbar badge](configuration.md#toolbar-badge).
- **Unsorted** — nothing set yet. This is the new pile: each row carries
  **Today · This week · Whenever** inline, so sorting it is one click a row.
- **This week** — due by Sunday.
- **Alerts** — conditions Tickler spots itself (an overdue CEO heartbeat, a
  routine that stopped firing, an interrupted task). They have no triage; they
  leave when the condition clears.
- **Whenever** — no deadline, or a date beyond this week. Starts folded.
- **Snoozed** — hidden until the snooze ends. Starts folded, and appears in no
  other grouping.

The header counts what matters for the day: *3 today (1 overdue) · 7 unsorted
· 1 snoozed*.

Every row that can be triaged has a calendar button at the end:

![A row's triage menu: decide by, snooze, archive](screenshots/queue-triage-menu.png)

- **Decide by** Today, This week or Whenever — or **Back to unsorted**.
- **Snooze** for 1 hour, 4 hours, until tomorrow 9:00, or a week; **Wake now**
  on a snoozed row.
- **Archive** takes the item off the feed for good (Paperclip keeps it, and
  its Decisions page can revive it).

Changes show at once and are confirmed on the next refetch; if the write
fails, the row goes back and a toast says why.

### When the agent checks back

An agent can tell Paperclip it will look at a task again at a set time (a
one-shot issue monitor). When a row's task has one still to come, the row's
small line ends with *agent checks back 14:30* — a time today, or a day and
time after today. Hover it for the full date. It is read-only: Tickler shows
the time but cannot set or clear it, and it goes away once that time passes.

## The three severity buckets

Grouped by **Severity**, the queue is "how long can this wait":

- **Now** — approvals, critical attention, an overdue CEO heartbeat.
- **Soon** — high-severity attention, routines that stopped firing or failed.
- **Later** — medium and low severity.

Within a bucket, items are ordered by an internal rank and then by age.

![The same queue grouped by severity](screenshots/queue-by-severity.png)

## Controls

![The queue's controls: grouping, sort, and the age filter chips](screenshots/queue-controls.png)

**Grouping** — Decide by, Severity, Org, Kind, Project, Age. Persisted per browser.

**Sort** — `oldest` or `newest`. This is only the age tiebreaker: severity, then
rank inside the bucket, always wins. It decides which of two equally urgent
items you see first, not whether an urgent thing outranks an old one. Items with
no timestamp sort last either way.

**Age chips** — All / Today / Yesterday / Last week / Old, with a count on each.
This is a *filter*, not a grouping: the point is to make a 137-item list
readable by putting three quarters of it out of sight, which grouping alone
cannot do because every group is still on the page. Persisted, because which
slice of the backlog you work is a habit rather than a glance.

The age buckets are calendar days, measured from local midnight — not rolling
hours. An item raised at 9pm last night is *yesterday's* at 8am today, even
though it is eleven hours old. The same buckets drive the Age grouping and the
chips, so the two can never disagree about which pile something is in. An item
with no timestamp reads as today's rather than being buried under "Old". The
**Today** bucket is also the number on Tickler's button in the breadcrumb bar;
see [Toolbar badge](configuration.md#toolbar-badge).

**Company focus** — clicking an org in the Orgs list filters the queue to that company; a
"Show all companies" control appears while the filter is on. Not persisted.

## Grouping by company

Reads as a per-company worklist. Useful when you are going to sit down and clear
one company.

![The queue grouped by company](screenshots/queue-by-company.png)

## Grouping by project

Cuts the same items the other way, which is how you find the one project quietly
generating half the noise.

![The queue grouped by project](screenshots/queue-by-project.png)

## Acting on an item

Actions are inline, so you rarely need to leave the page, let alone open the
company:

![Inline Approve and Reject on an approval](screenshots/queue-actions.png)

![A confirmation with its two choices on the row](screenshots/queue-confirmation.png)

<img src="screenshots/queue-question.png" alt="An agent's two questions, answered in place: each option a full-width row, the questions numbered 1 of 2 and 2 of 2, and Add a note below" width="400">

- **Approve / Reject** on an approval. The row is titled by the task the
  approval belongs to (or the request's own words, or "Hire <name>"), with the
  approval's type on the small line underneath, so two pending approvals never
  look alike.
- **Answer** on a question, **Choose** on a confirmation — including structured
  `ask_user_questions` responses, with each question's options in place. A
  question that wants typed text shows its box straight away, the optional note
  sits behind **Add a note**, and **Send** stays off until the answers would be
  accepted — the line beside it says which question still needs one. On
  Paperclip v2026.1221.0 or later a choice question also has **Other**, for an
  answer in your own words, unless the agent turned that off — the same as
  Paperclip's own card. Screenshots in an answer still need Paperclip.
- **Decide** on a review, on Paperclip v2026.1221.0 or later. It opens the
  task's review or approval step: write a decision note (Paperclip needs one
  for both choices), then **Approve** or **Request changes**. Request changes
  only shows when there is someone to hand the work back to. Tickler sends the
  same request as Paperclip's own decision card, tied to the exact step and
  round you saw, so a stale tab or a double click can't land on a later one. If
  the review moved on, or you are no longer the reviewer, nothing is recorded
  and the dialog says **This review moved on**. If the step isn't waiting on
  you, or Paperclip is too old to guard the decision, the dialog points you to
  the task instead. Stalled reviews and reviews waiting on an approval keep
  **Open ↗**. Paperclip's own inbox sends normal reviews to the task's
  decision card; Tickler puts that card on the row.
- **Dismiss** beside them, on Paperclip v2026.1106.0 or later. It moves the
  request into the task thread's history, as Paperclip's own Dismiss does:
  nothing is answered or declined, the agent is not woken, and the request can
  still be answered from the thread. There is no confirm step, and the row
  reads **Dismissed, in history** until it leaves the queue. On an older
  Paperclip it is not offered. This is not **Archive**, which only takes the
  row off your own feed.
- **Open ↗** on anything, which takes you to the item in its own company.

A request dismissed anywhere — here, or in Paperclip — leaves the queue,
Need-you and alerts. Paperclip's attention feed still lists it, so Tickler
looks up each task's requests to tell; if that lookup fails, the row stays
rather than risk hiding a question that is still asked.

Clicking the excerpt under a headline expands the full prompt in place. For
thread interactions the feed only carries a server-truncated excerpt, so
expanding fetches the payload and shows every question; for anything else it
just unclamps the text.

When the agent gives starting text for a typed question, the box opens with it,
ready to edit. A partly-typed answer is kept as a draft — and wins over that
starting text, even when you cleared it on purpose — so a poll that arrives
mid-sentence does not lose what you have written. A typed answer is sent
exactly as written, spaces and line breaks included; only a blank one counts as
empty.

Cross-company links open in-app on a Paperclip that lets plugins link across
companies. If the host's sidebar has not followed within three seconds, Tickler
reloads the page to correct it. On any other Paperclip they do a **full page
load**, because the host would read the path as a page of the current company.

## Handled this week

At the foot of the queue, a folded line counts what **you** decided in the
last seven days, across every org on the board: *Handled this week · 12*.
Open it and each decision is a row — the task (identifier and title, or the
approval's own title when it has no task), what you did in Paperclip's own
words (*Approved*, *Answered*, *Changes requested*, *Decided: Partition by
month*, *Limit raised*, …), the org, and how long ago. A row links to the
decision in its task thread, or to the approval's page. Whether it is open is
remembered per browser.

It reads Paperclip's decision history (Paperclip v2026.1214.0 or later), the
same list as the **Handled by me or for me** view of its Decisions page, minus
the cards someone else handled on your behalf and the ones that simply
expired: this line is only what you did yourself. It covers every org, even
while the queue is narrowed to one. It refreshes every five minutes, and at
once for an org you have just approved or answered something in. A count
ending in **+** means one org has more than 500 entries in the week and only
the newest 500 were read.

On an older Paperclip, or when you are not signed in as a board user, the line
is simply not there.

## When it is empty

The empty state says which kind of empty it is — "Nothing needs you right now",
"Nothing from *Acme Robotics* needs you", or "Nothing here from today" — so you
can tell an actually-clear queue from a filter you forgot you set. The Unassigned
and Company groups still show under it when they hold anything.
