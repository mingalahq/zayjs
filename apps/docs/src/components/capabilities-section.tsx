import {
  IconBlocks as Blocks,
  IconCpu as Cpu,
  IconGlobe as Globe,
  IconStack2 as Layers,
  IconShieldCheck as ShieldCheck,
  IconDeviceMobile as Smartphone,
} from "@tabler/icons-react";

const CAPABILITIES = [
  {
    icon: Layers,
    title: "Modular Commerce Architecture",
    description:
      "Independent commerce domains connected through defineLink pivots and RemoteQueryEngine. Access related data across modules without tightly coupling database schemas or creating cross-module dependencies.",
  },
  {
    icon: Blocks,
    title: "Extensible Modules & Plugins",
    description:
      "Build custom commerce domains with @zay/module-sdk and @zay/admin-sdk. Extend functionality through configurable providers and plugins without modifying Core or existing modules.",
  },
  {
    icon: Cpu,
    title: "Durable Saga Workflows",
    description:
      "Orchestrate multi-step commerce operations with persisted execution checkpoints, configurable retries, timeouts, and reverse-order compensation. Recover failed workflows with controlled execution and manual intervention.",
  },
  {
    icon: ShieldCheck,
    title: "Authentication & API Security",
    description:
      "Secure Admin and Customer APIs with Better Auth, role-based access control, scoped API keys, rate limiting, and Idempotency-Key enforcement for reliable and safe request retries.",
  },
  {
    icon: Globe,
    title: "Multi-Currency, Tax & Shipping",
    description:
      "Support zero-, two-, and three-decimal currencies, including MMK, JPY, USD, and KWD. Configure regional tax rules, shipping options, stock locations, and service zones.",
  },
  {
    icon: Smartphone,
    title: "Typed SDK & Live OpenAPI 3.1",
    description:
      "Integrate commerce functionality through the typed @zay/js-sdk with Store, Admin, and Auth namespaces. Explore the live OpenAPI 3.1 contract directly at /openapi.json.",
  },
];

export function CapabilitiesSection() {
  return (
    <div className="grid w-full gap-px overflow-hidden bg-fd-border sm:grid-cols-2 lg:grid-cols-3">
      {CAPABILITIES.map(({ icon: Icon, title, description }) => (
        <div key={title} className="min-w-0 bg-fd-card p-6 transition hover:bg-fd-muted/60 sm:p-8">
          <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-fd-muted text-fd-foreground">
            <Icon className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-fd-foreground">{title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-fd-muted-foreground">{description}</p>
        </div>
      ))}
    </div>
  );
}
