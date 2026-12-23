const STYLE_ID = "tickler-toolbar-styles";

/**
 * The toolbar button's own stylesheet, small enough to inject on every host page.
 *
 * The bundle is evaluated on every Paperclip page because the toolbar button
 * lives in it, but the page sheet (`styles.ts`: 72 KB of utilities, plus a walk
 * of every host CSS rule to subtract duplicates) is only needed once
 * `TicklerPage` mounts (PLI-427). Until then the button cannot lean on Tailwind
 * classes: Tickler's are not injected yet, and the host's exist only while the
 * host's own source happens to use them. So the button and its error chip are
 * styled here, by data attribute, against the host's design tokens — the same
 * `--border`, `--muted-foreground`, `--radius`… the utilities resolve to.
 *
 * The rules are unlayered and attribute-scoped. Unlayered means they beat any
 * `@layer utilities` class on the same element, so this is the one place the
 * button's look is set. Attribute-scoped means they can only match Tickler's own
 * markup, so unlike the page sheet they need no subtraction against the host.
 *
 * `--tickler-alarm` is restated for the same reason the rest is: the page sheet
 * that defines it at `:root` may not be there yet. `toolbar-styles.test.ts`
 * keeps the two values equal to `tickler.css`.
 */
export const TOOLBAR_ALARM = { light: "#a1564e", dark: "#bd7d74" } as const;

const SPACING = "var(--spacing, 0.25rem)";

export const TOOLBAR_CSS = `
[data-tickler-toolbar],[data-tickler-error="chip"]{--tickler-alarm:${TOOLBAR_ALARM.light}}
.dark [data-tickler-toolbar],.dark [data-tickler-error="chip"]{--tickler-alarm:${TOOLBAR_ALARM.dark}}
[data-tickler-toolbar],[data-tickler-error="chip"]{display:inline-flex;height:calc(${SPACING} * 7);align-items:center;gap:calc(${SPACING} * 1.5);border:1px solid var(--border);border-radius:calc(var(--radius) * 0.8);padding-inline:calc(${SPACING} * 2);font-size:var(--text-compact);font-weight:var(--font-weight-medium, 500);text-decoration:none}
[data-tickler-toolbar]{color:var(--muted-foreground);transition-property:color,background-color,border-color,outline-color;transition-timing-function:cubic-bezier(0.4,0,0.2,1);transition-duration:150ms}
[data-tickler-toolbar]:hover{background-color:var(--accent);color:var(--foreground)}
[data-tickler-toolbar]:focus-visible{outline:2px solid var(--ring)}
[data-tickler-error="chip"]{color:var(--tickler-alarm);border-color:var(--tickler-alarm);border-color:color-mix(in oklab,var(--tickler-alarm) 40%,transparent)}
[data-tickler-toolbar]>svg,[data-tickler-error="chip"]>svg{height:calc(${SPACING} * 3.5);width:calc(${SPACING} * 3.5);flex-shrink:0}
[data-tickler-toolbar-label]{display:none}
@media (min-width:40rem){[data-tickler-toolbar-label]{display:inline}}
[data-tickler-today]{display:inline-grid;height:calc(${SPACING} * 4);min-width:calc(${SPACING} * 4);place-items:center;border-radius:calc(infinity * 1px);padding-inline:${SPACING};font-size:10.5px;line-height:1;font-weight:var(--font-weight-semibold, 600);font-variant-numeric:tabular-nums;background-color:var(--muted);color:var(--foreground)}
[data-tickler-today][data-overdue]{background-color:var(--tickler-alarm);background-color:color-mix(in oklab,var(--tickler-alarm) 20%,transparent);color:var(--tickler-alarm)}
`;

/** Injects the toolbar sheet once per document; a hot-reloaded bundle replaces its text. */
export function ensureToolbarStyles(): void {
  if (typeof document === "undefined") return;
  let tag = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement("style");
    tag.id = STYLE_ID;
    document.head.appendChild(tag);
  }
  if (tag.textContent !== TOOLBAR_CSS) tag.textContent = TOOLBAR_CSS;
}
