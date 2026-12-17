"use client";

import {
  IconCheck as Check,
  IconCopy as Copy,
  IconTerminal as Terminal,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

const INSTALL_COMMAND = "pnpm add -g github:mingalahq/zayjs-cli";

export function CliInstallChip() {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }

    try {
      await navigator.clipboard.writeText(INSTALL_COMMAND);
      setCopied(true);

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      console.warn("[docs] Clipboard copy failed:", err);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Copied install command" : `Copy command: ${INSTALL_COMMAND}`}
      className="group mt-5 inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-full border border-fd-border bg-fd-card/80 px-3.5 py-2 text-left font-mono text-xs text-fd-foreground shadow-xs backdrop-blur-sm transition hover:border-fd-primary/40 hover:bg-fd-accent/50 sm:text-[13px]"
    >
      <Terminal className="h-3.5 w-3.5 shrink-0 text-fd-primary" aria-hidden="true" />
      <code className="min-w-0 truncate select-all">{INSTALL_COMMAND}</code>
      <span className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-fd-muted-foreground transition group-hover:text-fd-foreground">
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </span>
    </button>
  );
}
