import type { SVGProps } from "react";

/**
 * The ticklet's colour: the amber tab in the source artwork (PLI-442).
 *
 * A literal rather than `--tickler-wait`. That token is the board's muted ochre
 * for a stalled task, and it shifts between themes; the ticklet is a brand
 * colour that has to read the same on the host's light and dark chrome, which
 * this amber does at the sizes the mark is drawn.
 */
export const TICKLET_COLOR = "#F2A93B";

/**
 * Tickler's own mark: an open file folder seen end-on, two faces meeting at a
 * centre crease, one held back so the crease is visible.
 *
 * With `waiting`, a ticklet — the amber tab of a card filed in it — stands up
 * out of the back of the folder. That is the mark's notification state: the
 * toolbar button draws it instead of a count pill when something is waiting
 * for you (PLI-442), so the icon itself is the badge.
 *
 * Drawn rather than imported so the folder inherits `currentColor` and sizes
 * off the same `h-*`/`w-*` utilities as the Lucide icons it sits among — the
 * two-tone fold is one colour at two opacities, not two colours, so it tracks
 * whatever the surrounding text is doing in light mode, dark mode, and on a
 * hover state that changes the text colour under it. Only the ticklet has a
 * colour of its own.
 *
 * The geometry is the supplied artwork's small-size cut
 * (`docs/brand/tickler-bare-on-dark-*-small.svg`), on its own 100×100 box: the
 * folder runs nearly edge to edge, so the mark reads at 14–16px. The ticklet's
 * base sits exactly on the back face's top edge, so it needs no clipping and
 * the folder looks the same with it or without it.
 *
 * `width`/`height` are set like Lucide's so an unsized instance renders at
 * 24px rather than filling its parent; both are presentation attributes, so a
 * Tailwind size class still wins.
 */
export function TicklerMark({ className, waiting = false, ...props }: TicklerMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={24}
      height={24}
      fill="none"
      aria-hidden="true"
      // A stable hook so a surface's own test can assert "the brand mark is
      // here" without restating the path data, and so it is identifiable in
      // the DOM inspector among the Lucide icons beside it.
      data-tickler-mark=""
      data-waiting={waiting || undefined}
      className={className}
      {...props}
    >
      {/* Front face, at full weight. */}
      <path d="M1 26 50 51v46L1 72Z" fill="currentColor" />
      {/* Back face. Same colour held back to 0.52, matching the artwork — one
          token, so the crease reads in any theme without a second colour. */}
      <path d="M50 51 99 26v46L50 97Z" fill="currentColor" fillOpacity={0.52} />
      {waiting && (
        // The ticklet. Its base runs along the back face's top edge.
        <path data-tickler-ticklet="" d="M62.5 44.62v-25L87.5 6.87v25Z" fill={TICKLET_COLOR} />
      )}
    </svg>
  );
}

type TicklerMarkProps = SVGProps<SVGSVGElement> & {
  /** Draw the ticklet: something is waiting for you. */
  waiting?: boolean;
};
