import { HomeLayout } from "fumadocs-ui/layouts/home";
import { baseOptions } from "@/app/layout.config";
import { BottomCtaSection } from "@/components/bottom-cta-section";
import { CapabilitiesSection } from "@/components/capabilities-section";
import { HeroSection } from "@/components/hero-section";
import { ModularArchitecture } from "@/components/modular-architecture";
import { SiteFooter } from "@/components/site-footer";
import { StatsSection } from "@/components/stats-section";

export default function HomePage() {
  return (
    <HomeLayout {...baseOptions}>
      <main className="flex flex-1 flex-col overflow-x-hidden">
        <HeroSection />
        <StatsSection />

        <section className="w-full px-0 py-16 sm:py-20">
          <CapabilitiesSection />
          <ModularArchitecture />
          <BottomCtaSection />
        </section>
        <SiteFooter />
      </main>
    </HomeLayout>
  );
}
