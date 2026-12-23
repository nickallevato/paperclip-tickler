/**
 * Puts back the spaces the host's specifier rewrite needs, so the UI bundle can
 * be whitespace-minified (PLI-427).
 *
 * The host imports the UI bundle from a blob URL after a literal string replace
 * of its bare specifiers (ui/src/plugins/slots.tsx, rewriteBareSpecifiers()):
 *
 *   result.replaceAll(` from "react"`, ` from "<blob>"`)
 *   result.replaceAll(`import "react"`, `import "<blob>"`)
 *
 * Whitespace minification emits `}from"react"` and `import"react"`, which that
 * replace misses; the browser then cannot resolve `react`, the dynamic import
 * fails, and the host renders its slot placeholder instead of the page with no
 * console error pointing here. So the build minifies everything and then
 * inserts the two spaces back at those import sites only.
 *
 * Insert-only on purpose: every edit is a space added at a known column, which
 * is what lets `shiftSourceMap` keep `index.js.map` pointing at the right code.
 * `findUnrewritable` is the check that the result is what the host can read —
 * the build fails on it rather than shipping a bundle that silently does not
 * load.
 */

/** Every bare specifier the host rewrites, as listed in rewriteBareSpecifiers(). */
export const HOST_SPECIFIERS = [
  "@paperclipai/plugin-sdk/ui",
  "@paperclipai/plugin-sdk/ui/hooks",
  "react/jsx-runtime",
  "react-dom/client",
  "react-dom",
  "react",
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const SPEC_ALT = HOST_SPECIFIERS.map(escapeRe).join("|");

/**
 * `from` or `import` as a keyword (not the tail of an identifier or a property),
 * optional whitespace, then a quoted host specifier. The quote is captured so
 * `"react"` and `'react'` both count and the closing quote must match.
 */
const IMPORT_SITE = new RegExp(`(?<![\\w$.])(from|import)(\\s*)(["'])(${SPEC_ALT})\\3`, "g");

/**
 * @param {string} code
 * @returns {{ code: string, inserts: number[] }} the respaced code, and the
 *   offsets (into the input) at which a single space was inserted, ascending.
 */
export function restoreSpecifierSpacing(code) {
  /** @type {number[]} */
  const inserts = [];
  for (const m of code.matchAll(IMPORT_SITE)) {
    const [, keyword, gap] = m;
    const at = m.index;
    // ` from "x"` needs whitespace before `from`; `}from"x"` gets one.
    if (keyword === "from" && at > 0 && !/\s/.test(code[at - 1])) inserts.push(at);
    // ...and one after the keyword, where minify left none.
    if (gap === "") inserts.push(at + keyword.length);
  }
  let out = "";
  let last = 0;
  for (const at of inserts) {
    out += code.slice(last, at) + " ";
    last = at;
  }
  return { code: out + code.slice(last), inserts };
}

/**
 * Quoted host specifiers that the host's replace would NOT reach — anything not
 * written exactly ` from "x"` or `import "x"`. Empty means the bundle will load.
 *
 * @param {string} code
 * @returns {string[]} a short excerpt around each miss
 */
export function findUnrewritable(code) {
  const misses = [];
  for (const spec of HOST_SPECIFIERS) {
    for (const q of ['"', "'"]) {
      const quoted = `${q}${spec}${q}`;
      let i = code.indexOf(quoted);
      while (i !== -1) {
        const ok = code.endsWith(" from ", i) ? true : code.endsWith("import ", i);
        if (!ok) misses.push(code.slice(Math.max(0, i - 24), i + quoted.length));
        i = code.indexOf(quoted, i + 1);
      }
    }
  }
  return misses;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeVlq(str) {
  const out = [];
  let value = 0;
  let shift = 0;
  for (const ch of str) {
    const digit = B64.indexOf(ch);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
    } else {
      out.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0;
      shift = 0;
    }
  }
  return out;
}

function encodeVlq(n) {
  let v = n < 0 ? (-n << 1) | 1 : n << 1;
  let s = "";
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v > 0) digit |= 32;
    s += B64[digit];
  } while (v > 0);
  return s;
}

/**
 * Moves each mapping's generated column right by the spaces inserted before it
 * on its line. Only the first field of each segment (the generated column) is
 * touched; sources, names and original positions are unchanged.
 *
 * @param {string} mapJson  the source map as esbuild wrote it
 * @param {string} original the code the map was written for
 * @param {number[]} inserts offsets from `restoreSpecifierSpacing`
 * @returns {string}
 */
export function shiftSourceMap(mapJson, original, inserts) {
  if (inserts.length === 0) return mapJson;
  // Insert offsets → (line, column) in the original code.
  /** @type {Map<number, number[]>} */
  const byLine = new Map();
  let line = 0;
  let lineStart = 0;
  let cursor = 0;
  for (const at of inserts) {
    for (; cursor < at; cursor++) {
      if (original.charCodeAt(cursor) === 10) {
        line++;
        lineStart = cursor + 1;
      }
    }
    if (!byLine.has(line)) byLine.set(line, []);
    byLine.get(line).push(at - lineStart);
  }

  const map = JSON.parse(mapJson);
  map.mappings = map.mappings
    .split(";")
    .map((segments, lineNo) => {
      const cols = byLine.get(lineNo);
      if (!cols || segments === "") return segments;
      let prevOld = 0;
      let prevNew = 0;
      return segments
        .split(",")
        .map((seg) => {
          const fields = decodeVlq(seg);
          const oldCol = prevOld + fields[0];
          // An insert AT a segment's column lands before that token, so it counts.
          const newCol = oldCol + cols.filter((c) => c <= oldCol).length;
          fields[0] = newCol - prevNew;
          prevOld = oldCol;
          prevNew = newCol;
          return fields.map(encodeVlq).join("");
        })
        .join(",");
    })
    .join(";");
  return JSON.stringify(map);
}
