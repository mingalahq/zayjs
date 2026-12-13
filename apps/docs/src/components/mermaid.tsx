"use client";

import { useEffect, useId, useRef, useState } from "react";

interface MermaidProps {
  chart: string;
}

function getIsDarkTheme(): boolean {
  if (typeof document === "undefined") {
    return false;
  }

  const root = document.documentElement;

  return root.classList.contains("dark") || root.getAttribute("data-theme") === "dark";
}

export function Mermaid({ chart }: MermaidProps) {
  const reactId = useId();
  const baseRenderId = `zay-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const renderCountRef = useRef(0);
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [isDark, setIsDark] = useState<boolean>(false);

  useEffect(() => {
    setIsDark(getIsDarkTheme());

    const observer = new MutationObserver(() => {
      setIsDark(getIsDarkTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;

    async function renderDiagram() {
      try {
        const mermaidModule = await import("mermaid");
        const mermaid = mermaidModule.default;

        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: isDark ? "dark" : "default",
          fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
          flowchart: {
            curve: "basis",
            padding: 16,
            useMaxWidth: true,
          },
          sequence: {
            useMaxWidth: true,
            diagramMarginX: 24,
            diagramMarginY: 16,
            boxMargin: 8,
            noteMargin: 10,
            messageMargin: 32,
          },
        });

        renderCountRef.current += 1;
        const result = await mermaid.render(`${baseRenderId}-${renderCountRef.current}`, chart);

        if (active) {
          setSvg(result.svg);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to render diagram");
        }
      }
    }

    void renderDiagram();

    return () => {
      active = false;
    };
  }, [baseRenderId, chart, isDark]);

  if (error) {
    return (
      <div className="not-prose my-6 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-xs text-fd-muted-foreground">
        <div className="font-medium text-fd-foreground">Diagram rendering error</div>
        <pre className="mt-2 overflow-x-auto text-[11px]">{error}</pre>
      </div>
    );
  }

  return (
    <figure className="not-prose my-6 overflow-x-auto rounded-xl border border-fd-border bg-fd-card p-4 sm:p-6">
      {svg ? (
        <div
          className="flex min-w-0 justify-center [&_svg]:h-auto [&_svg]:max-w-full"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid generates sanitized SVG output from static MDX chart definitions
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="flex min-h-[120px] items-center justify-center text-xs text-fd-muted-foreground">
          Rendering diagram...
        </div>
      )}
    </figure>
  );
}
