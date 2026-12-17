import { ZayLogo } from "@zay/ui";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

export const discordLink = {
  type: "icon" as const,
  text: "Discord",
  label: "Join the ZayJS Discord community",
  url: "https://discord.gg/6zTwhCj8FD",
  external: true,
  icon: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-5">
      <path d="M19.54 5.34A16.9 16.9 0 0 0 15.35 4l-.18.37-.28.57a15.55 15.55 0 0 0-5.78 0l-.46-.94A16.9 16.9 0 0 0 4.46 5.34C2.26 8.63 1.65 11.82 1.92 14.96a16.7 16.7 0 0 0 5.04 2.56l1.23-1.69a10.7 10.7 0 0 1-1.93-.93l.47-.37a11.98 11.98 0 0 0 10.54 0l.47.37c-.62.36-1.26.67-1.93.93l1.23 1.69a16.7 16.7 0 0 0 5.04-2.56c.32-3.64-.55-6.8-2.54-9.62ZM8.71 13.42c-.96 0-1.74-.88-1.74-1.96 0-1.08.76-1.96 1.74-1.96.99 0 1.76.89 1.74 1.96 0 1.08-.75 1.96-1.74 1.96Zm6.58 0c-.96 0-1.74-.88-1.74-1.96 0-1.08.76-1.96 1.74-1.96.99 0 1.76.89 1.74 1.96 0 1.08-.75 1.96-1.74 1.96Z" />
    </svg>
  ),
};

export const baseOptions: BaseLayoutProps = {
  nav: {
    title: (
      <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
        <ZayLogo size={24} />
        <span>ZayJS</span>
      </span>
    ),
  },
  githubUrl: "https://github.com/mingalahq/zayjs",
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
    discordLink,
  ],
};
