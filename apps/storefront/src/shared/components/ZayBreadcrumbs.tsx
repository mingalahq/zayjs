"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  cn,
} from "@zay/ui";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

interface ZayBreadcrumbs {
  label: string;
  href?: string;
}

export function ZayBreadcrumbs({
  items,
  className,
}: {
  items: readonly ZayBreadcrumbs[];
  className?: string;
}) {
  return (
    <Breadcrumb className={cn("min-w-0 text-neutral-500", className)}>
      <BreadcrumbList className="min-w-0 gap-x-1.5 gap-y-1 text-neutral-500">
        {items.map((item, index) => {
          const isCurrentPage = index === items.length - 1;
          let breadcrumbContent: ReactNode;

          if (isCurrentPage) {
            breadcrumbContent = (
              <BreadcrumbPage className="max-w-[60vw] truncate text-neutral-950 sm:max-w-xs">
                {item.label}
              </BreadcrumbPage>
            );
          } else if (item.href) {
            breadcrumbContent = (
              <Link
                href={item.href}
                className="max-w-[60vw] truncate transition-colors hover:text-neutral-950 sm:max-w-xs"
              >
                {item.label}
              </Link>
            );
          } else {
            breadcrumbContent = (
              <span className="max-w-[60vw] truncate sm:max-w-xs">{item.label}</span>
            );
          }

          return (
            <Fragment key={item.href ?? item.label}>
              {index > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem className="min-w-0">{breadcrumbContent}</BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
