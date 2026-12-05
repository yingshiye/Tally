"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Copy text and show a short "Copied" state. `error` is set when the browser refuses. */
export function useCopyToClipboard(resetMs = 1500) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = useCallback(
    async (text: string) => {
      setError(null);
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), resetMs);
        return true;
      } catch {
        setError("Your browser blocked copying.");
        return false;
      }
    },
    [resetMs],
  );

  return { copied, error, copy };
}
