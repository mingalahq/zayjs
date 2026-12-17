import { IconArrowRight as ArrowRight } from "@tabler/icons-react";
import Link from "next/link";
import { CliInstallChip } from "@/components/cli-install-chip";
import { HeroShowcase } from "@/components/hero-showcase";

export function HeroSection() {
  return (
    <section className="zay-hero-grid border-b border-fd-border px-4 py-12 sm:px-6 sm:py-16 lg:py-24">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 md:grid-cols-[9fr_11fr] md:gap-8 lg:gap-12">
        <div className="zay-fade-up flex flex-col items-start text-left">
          <h1 className="text-3xl font-bold tracking-tight text-fd-foreground sm:text-4xl lg:text-5xl xl:text-[3.25rem] xl:leading-[1.08]">
            Build commerce without framework lock-in.
          </h1>

          <p className="mt-5 max-w-xl text-sm leading-relaxed text-fd-muted-foreground sm:text-base lg:text-lg">
            Headless commerce API, Admin Console, Next.js Storefront, plugin system, and typed SDK
            for web and mobile.
          </p>

          <div className="mt-7 grid w-full grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
            <Link
              href="/docs/getting-started/installation"
              className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-fd-primary px-5 py-2.5 text-sm font-medium text-fd-primary-foreground shadow-sm transition hover:opacity-90 sm:col-span-1"
            >
              Get Started
              <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href="https://zay-console.vercel.app/login?demo=1"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-fd-border bg-fd-card px-4 py-2.5 text-sm font-medium text-fd-foreground transition hover:bg-fd-accent sm:px-5"
            >
              View Demo
            </a>
            <Link
              href="/docs/plugins"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-fd-border bg-fd-card px-4 py-2.5 text-sm font-medium text-fd-muted-foreground transition hover:bg-fd-accent/60 hover:text-fd-foreground sm:border-transparent sm:bg-transparent"
            >
              Explore Plugins
            </Link>
          </div>

          <CliInstallChip />
        </div>

        {/* Right Column (55%): Admin Console + Storefront Preview */}
        <div className="zay-fade-up-delayed min-w-0">
          <HeroShowcase />
        </div>
      </div>
    </section>
  );
}
