import esbuild from "esbuild";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPluginBundlerPresets } from "@paperclipai/plugin-sdk/bundlers";
import { findUnrewritable, restoreSpecifierSpacing, shiftSourceMap } from "./scripts/host-specifiers.mjs";

/**
 * Uses the SDK's bundler presets rather than hand-rolled esbuild options.
 *
 * The presets encode the host loader contract: the UI bundle externalizes
 * react/react-dom/jsx-runtime and `@paperclipai/plugin-sdk/ui` (the host bridge
 * rewrites those bare specifiers to blob URLs at load time), while the worker
 * bundle inlines the SDK so `dist/worker.js` runs standalone.
 */
const presets = createPluginBundlerPresets({ uiEntry: "src/ui/index.ts" });

/**
 * The UI bundle is fully minified, then respaced at its host imports.
 *
 * The host rewrites the bundle's bare specifiers to blob URLs before importing
 * it, and that rewrite is a literal string replace requiring a leading space:
 *
 *   result.replaceAll(` from "react"`, ` from "<blob>"`)
 *   — ui/src/plugins/slots.tsx, rewriteBareSpecifiers()
 *
 * Whitespace minification emits `from"react"`, which the rewrite misses. The
 * browser then cannot resolve the bare specifier, the dynamic import fails, and
 * the host silently renders its slot placeholder ("Tickler: Tickler") instead of
 * the page — with no console error pointing at the cause.
 *
 * Until PLI-427 that meant whitespace minification stayed off, which left the
 * bundle about a third larger than it needs to be — and it is evaluated on every
 * host page, because the toolbar button lives in it. Now esbuild writes nothing
 * itself (`write: false`); the `tickler-host-specifiers` plugin below puts the
 * two spaces back at each host import (scripts/host-specifiers.mjs), shifts the
 * source map to match, and fails the build if any host specifier is still in a
 * form the rewrite would miss.
 */
presets.esbuild.ui.minifyIdentifiers = true;
presets.esbuild.ui.minifySyntax = true;
presets.esbuild.ui.minifyWhitespace = true;
presets.esbuild.ui.write = false;
// The compiled utility stylesheet is bundled as a string and injected at
// runtime (src/ui/styles.ts) — the host loads no plugin CSS of its own.
presets.esbuild.ui.loader = { ...(presets.esbuild.ui.loader ?? {}), ".css": "text" };

const root = dirname(fileURLToPath(import.meta.url));
const reactDomCompat = resolve(root, "src/ui/react-dom-compat.ts");

/**
 * Every `react-dom` import in the UI bundle goes through
 * `src/ui/react-dom-compat.ts`, which is where the reason lives: the host's
 * shim exports five names and `@dnd-kit/core` asks for a sixth, which is an ES
 * module link error and takes the whole plugin down with it.
 *
 * `onResolve` rather than `alias`, and rather than dropping `react-dom` from
 * `external`, because both of those are indiscriminate: the compat module's own
 * `import ReactDOM from "react-dom"` has to keep reaching the host shim, or it
 * resolves to itself (alias) or bundles a second copy of React's DOM renderer
 * (no external). A plugin sees the importer, so it can make that one line the
 * exception. Only the bare `react-dom` is touched — `react-dom/client` does not
 * match the filter and stays external as it was.
 */
presets.esbuild.ui.plugins = [
  ...(presets.esbuild.ui.plugins ?? []),
  {
    name: "tickler-react-dom-compat",
    setup(build) {
      build.onResolve({ filter: /^react-dom$/ }, (args) =>
        args.importer === reactDomCompat
          ? { path: "react-dom", external: true }
          : { path: reactDomCompat },
      );
    },
  },  {
    name: "tickler-host-specifiers",
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length > 0 || !result.outputFiles) return;
        const js = result.outputFiles.find((f) => f.path.endsWith(".js"));
        const map = result.outputFiles.find((f) => f.path.endsWith(".js.map"));
        const { code, inserts } = restoreSpecifierSpacing(js.text);
        const misses = findUnrewritable(code);
        if (misses.length > 0) {
          return {
            errors: misses.map((excerpt) => ({
              text: `host specifier the loader cannot rewrite (needs \` from "x"\` or \`import "x"\`): ${excerpt}`,
            })),
          };
        }
        for (const f of result.outputFiles) mkdirSync(dirname(f.path), { recursive: true });
        writeFileSync(js.path, code);
        if (map) writeFileSync(map.path, shiftSourceMap(map.text, js.text, inserts));
      });
    },
  },
];
/**
 * The demo fixture ships as a real file rather than being bundled into the UI
 * JS, so it can be edited (renamed companies, different ticket titles) and
 * picked up on the next page load without a rebuild. The host serves anything
 * under `dist/ui/` with the right MIME type, so a plain copy is all it takes.
 */
function copyDemoData() {
  mkdirSync("dist/ui", { recursive: true });
  copyFileSync("src/ui/demo/demo-data.json", "dist/ui/demo-data.json");
}

const watch = process.argv.includes("--watch");

const workerCtx = await esbuild.context(presets.esbuild.worker);
const manifestCtx = await esbuild.context(presets.esbuild.manifest);
const uiCtx = await esbuild.context(presets.esbuild.ui);

copyDemoData();

if (watch) {
  await Promise.all([workerCtx.watch(), manifestCtx.watch(), uiCtx.watch()]);
  console.log("esbuild watch mode enabled for worker, manifest, and ui");
} else {
  await Promise.all([workerCtx.rebuild(), manifestCtx.rebuild(), uiCtx.rebuild()]);
  await Promise.all([workerCtx.dispose(), manifestCtx.dispose(), uiCtx.dispose()]);
}
