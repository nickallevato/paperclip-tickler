import { repairRememberedTicklerPaths } from "./host/company-path-memory";

// No stylesheet work here (PLI-427). The bundle evaluates on every host page,
// so the page sheet is injected by `TicklerPage` when it mounts, and the
// toolbar button injects its own small sheet (`toolbar-styles.ts`).
//
// The bundle evaluates on every host page, so this clears entries left by
// earlier visits before any company switch can read them (GH#79).
repairRememberedTicklerPaths();

export { TicklerPage } from "./TicklerPage";
export { TicklerToolbarButton } from "./TicklerToolbarButton";
