import { IconArrowRight as ArrowRight } from "@tabler/icons-react";
import Link from "next/link";

export function BottomCtaSection() {
  return (
    <div className="mt-16 border-y border-fd-border bg-fd-card p-8 text-center sm:p-12">
      <h2 className="text-2xl font-semibold tracking-tight text-fd-foreground">
        Own your commerce stack.
      </h2>
      <p className="mt-3 text-sm text-fd-muted-foreground sm:text-base">
        Build flexible commerce applications with a modular TypeScript framework.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          href="/docs/getting-started/installation"
          className="inline-flex items-center gap-2 rounded-lg bg-fd-primary px-5 py-2.5 text-sm font-medium text-fd-primary-foreground transition hover:opacity-90"
        >
          Get Started
          <ArrowRight className="h-4 w-4" />
        </Link>
        <Link
          href="/docs"
          className="inline-flex items-center gap-2 rounded-lg border border-fd-border bg-fd-background px-5 py-2.5 text-sm font-medium text-fd-foreground transition hover:bg-fd-accent"
        >
          Documentation
        </Link>
      </div>
    </div>
  );
}
