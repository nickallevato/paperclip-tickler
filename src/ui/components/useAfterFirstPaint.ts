import { startTransition, useEffect, useState } from "react";

/**
 * False for the first frame, true once the browser has painted it.
 *
 * For holding back what is below the fold, so opening the page paints what the
 * reader sees first and builds the rest in a separate, interruptible render.
 */
export function useAfterFirstPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The frame callback runs before the paint; the timeout queued in it, after.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => startTransition(() => setPainted(true)));
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);
  return painted;
}
