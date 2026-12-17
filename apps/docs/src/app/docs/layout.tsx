import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";
import { baseOptions, discordLink } from "@/app/layout.config";
import { DocsSidebarItem } from "@/components/docs-sidebar-components";
import { source } from "@/lib/source";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <DocsLayout
      tree={source.pageTree}
      {...baseOptions}
      links={[discordLink]}
      sidebar={{
        components: {
          Item: DocsSidebarItem,
        },
      }}
    >
      {children}
    </DocsLayout>
  );
}
