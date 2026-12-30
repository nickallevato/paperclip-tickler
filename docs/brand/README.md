# Brand

Tickler's mark is an open file folder seen end-on: two faces meeting at a
centre crease, the back one held back so the crease shows. A tickler file is a
run of folders, and the mark is one of them. (The original mark predates the
rename: the plugin was called Plica, Latin for "fold".)

The mark has two states, supplied on PLI-442:

| | |
| --- | --- |
| **clear** | The folder alone. Nothing is waiting. |
| **waiting** | An amber ticklet (`#F2A93B`) stands up out of the back of the folder: the tab of a card filed in it. This is the notification badge. |

The toolbar button draws **waiting** when something arrived today, in place of
the number pill it used to carry. The count itself is in the button's tooltip
and accessible name.

## Files

| File | What it is |
| --- | --- |
| `tickler-bare-on-dark-{clear,waiting}.svg` | Source artwork, 100×100, with a little margin. |
| `tickler-bare-on-dark-{clear,waiting}-small.svg` | The same, run nearly edge to edge for 16–32px. This is the cut the component traces. |
| `tickler-bare-on-dark-*-{16,256,512}.png`, `*-small-256.png` | Rasters of the above. |
| `tickler-bare-on-dark-{clear,waiting}.ico` | Favicons. |
| `tickler-icon.png` | The earlier mark on a dark tile, for the README header. |
| `tickler-mark-256.png` | The earlier mark as first supplied on PLI-24. |

"Bare on dark" means a transparent background with the folder in a fixed cream
(`#F7F4EE`), made to sit on a dark surface.

These files are here for provenance. Nothing in the plugin loads them. Every
surface that shows the mark renders
[`src/ui/components/TicklerMark.tsx`](../../src/ui/components/TicklerMark.tsx),
an SVG traced from the small cut. A component inherits `currentColor`, so it
survives light mode, dark mode, and a hover state that recolours the text beside
it; a PNG in one fixed cream does none of that.

## The geometry, if the SVG ever has to be redrawn

On the artwork's 100×100 box (the small cut):

| | |
| --- | --- |
| Front face | `M1,26 L50,51 V97 L1,72 Z`, `currentColor` |
| Back face | `M50,51 L99,26 V72 L50,97 Z`, `currentColor` at `0.52` opacity |
| Ticklet | `M62.5,44.62 V19.62 L87.5,6.87 V31.87 Z`, `#F2A93B` |

The ticklet is 25 wide and 25 tall on its vertical edges, and its base lies
exactly on the back face's top edge, so it needs no clipping and the folder is
identical in both states.
