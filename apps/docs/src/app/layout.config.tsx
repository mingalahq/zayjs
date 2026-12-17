import { ZayLogo } from "@zay/ui";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

export const baseOptions: BaseLayoutProps = {
  nav: {
    title: (
      <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
        <ZayLogo size={24} />
        <span>ZayJS</span>
      </span>
    ),
  },
  links: [
    {
      text: "Docs",
      url: "/docs",
      active: "nested-url",
    },
    {
      text: "SDK",
      url: "/docs/sdk",
      active: "nested-url",
    },
    {
      text: "Plugins",
      url: "/docs/plugins",
      active: "nested-url",
    },
    {
      text: "API",
      url: "/docs/reference/api-reference",
    },
  ],
};
