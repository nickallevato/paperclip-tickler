// Types for host-specifiers.mjs, so `src/bundle.test.ts` can import the build's
// own check rather than restate it.
export declare const HOST_SPECIFIERS: readonly string[];
export declare function restoreSpecifierSpacing(code: string): { code: string; inserts: number[] };
export declare function findUnrewritable(code: string): string[];
export declare function shiftSourceMap(mapJson: string, original: string, inserts: number[]): string;
