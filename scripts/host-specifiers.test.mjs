// @vitest-environment node
// esbuild checks for a real TextEncoder, which jsdom replaces.
import esbuild from "esbuild";
import { describe, expect, it } from "vitest";

import { HOST_SPECIFIERS, findUnrewritable, restoreSpecifierSpacing, shiftSourceMap } from "./host-specifiers.mjs";

/**
 * The host's loader, reduced to what matters here: the same literal replaces as
 * rewriteBareSpecifiers() in ui/src/plugins/slots.tsx. If this stops matching
 * upstream, the build's guard is checking the wrong contract.
 */
function hostRewrite(source) {
  let result = source;
  for (const spec of HOST_SPECIFIERS) {
    for (const q of ['"', "'"]) {
      const from = `${q}${spec}${q}`;
      const to = `${q}blob:${spec}${q}`;
      result = result.replaceAll(` from ${from}`, ` from ${to}`);
      result = result.replaceAll(`import ${from}`, `import ${to}`);
    }
  }
  return result;
}

/** A bare host specifier is still in the code — the browser would fail to resolve it. */
const hasBareSpecifier = (code) =>
  HOST_SPECIFIERS.some((s) => code.includes(`"${s}"`) || code.includes(`'${s}'`));

const SAMPLE = `
import "react";
import * as React from "react";
import { useState } from "react";
import { jsx } from "react/jsx-runtime";
import { createPortal } from "react-dom";
import { usePluginData } from "@paperclipai/plugin-sdk/ui";
export function App() {
  const [n] = useState(0);
  return jsx("div", { children: [n, React.version, createPortal, usePluginData] });
}
`;

async function minify(code) {
  const out = await esbuild.transform(code, { format: "esm", minify: true, loader: "js" });
  return out.code;
}

describe("restoreSpecifierSpacing", () => {
  it("makes a whitespace-minified bundle loadable by the host's rewrite", async () => {
    const minified = await minify(SAMPLE);
    // The failure this exists for: esbuild drops the spaces the host needs.
    expect(hasBareSpecifier(hostRewrite(minified))).toBe(true);
    expect(findUnrewritable(minified).length).toBeGreaterThan(0);

    const { code } = restoreSpecifierSpacing(minified);
    expect(findUnrewritable(code)).toEqual([]);
    expect(hasBareSpecifier(hostRewrite(code))).toBe(false);
  });

  it("inserts spaces and nothing else", async () => {
    const minified = await minify(SAMPLE);
    const { code, inserts } = restoreSpecifierSpacing(minified);
    expect(code.length).toBe(minified.length + inserts.length);
    expect(code.replace(/ /g, "")).toBe(minified.replace(/ /g, ""));
  });

  it("leaves unminified imports exactly as they were", () => {
    const { code, inserts } = restoreSpecifierSpacing(SAMPLE);
    expect(inserts).toEqual([]);
    expect(code).toBe(SAMPLE);
  });

  it("handles each minified shape esbuild emits", () => {
    expect(restoreSpecifierSpacing(`}from"react";`).code).toBe(`} from "react";`);
    expect(restoreSpecifierSpacing(`import*as a from"react";`).code).toBe(`import*as a from "react";`);
    expect(restoreSpecifierSpacing(`;import"react-dom";`).code).toBe(`;import "react-dom";`);
    expect(restoreSpecifierSpacing(`}from'react/jsx-runtime'`).code).toBe(`} from 'react/jsx-runtime'`);
  });

  it("does not touch lookalike specifiers or identifiers", () => {
    for (const src of [`}from"react-query"`, `x.from"react"`, `$from"react"`, `}from"reactx"`]) {
      expect(restoreSpecifierSpacing(src).code).toBe(src);
    }
  });
});

describe("findUnrewritable", () => {
  it("flags a host specifier the rewrite would miss", () => {
    expect(findUnrewritable(`}from"react";`)).toHaveLength(1);
    expect(findUnrewritable(`}\nfrom "react";`)).toHaveLength(1);
    expect(findUnrewritable(`const name = "react";`)).toHaveLength(1);
  });

  it("passes both forms the host rewrites", () => {
    expect(findUnrewritable(`import { a } from "react"; import 'react-dom';`)).toEqual([]);
  });
});

describe("shiftSourceMap", () => {
  it("keeps every mapping on the token it pointed at", async () => {
    const built = await esbuild.transform(SAMPLE, {
      format: "esm",
      minify: true,
      loader: "js",
      sourcemap: "external",
      sourcefile: "sample.js",
    });
    const { code, inserts } = restoreSpecifierSpacing(built.code);
    const shifted = JSON.parse(shiftSourceMap(built.map, built.code, inserts));
    const before = generatedColumns(JSON.parse(built.map).mappings);
    const after = generatedColumns(shifted.mappings);

    expect(after.map((l) => l.length)).toEqual(before.map((l) => l.length));
    const oldLines = built.code.split("\n");
    const newLines = code.split("\n");
    before.forEach((cols, line) =>
      cols.forEach((col, i) => expect(newLines[line][after[line][i]]).toBe(oldLines[line][col])),
    );
    // Something actually moved, or the test is vacuous.
    expect(after.flat()).not.toEqual(before.flat());
  });

  it("returns the map untouched when nothing was inserted", () => {
    const map = '{"version":3,"mappings":"AAAA,CAAC"}';
    expect(shiftSourceMap(map, "ab", [])).toBe(map);
  });
});

/** Absolute generated columns per line — enough of a VLQ reader to check the shift. */
function generatedColumns(mappings) {
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  return mappings.split(";").map((line) => {
    let col = 0;
    if (line === "") return [];
    return line.split(",").map((seg) => {
      let value = 0;
      let shift = 0;
      for (const ch of seg) {
        const d = B64.indexOf(ch);
        value += (d & 31) << shift;
        if (d & 32) {
          shift += 5;
          continue;
        }
        col += value & 1 ? -(value >>> 1) : value >>> 1;
        break;
      }
      return col;
    });
  });
}
