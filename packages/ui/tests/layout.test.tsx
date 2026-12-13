import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  ScrollArea,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarItem,
  StatCard,
} from "../src/index.js";

describe("ZayUI Phase 4 Layout", () => {
  it("renders composable Card, PageHeader, Breadcrumb, StatCard, Sidebar, ScrollArea, and EmptyState", async () => {
    vi.useFakeTimers();

    try {
      await act(async () => {
        render(
          <div>
            <Sidebar>
              <SidebarContent>
                <SidebarGroup label="Catalog">
                  <SidebarItem href="/products" active>
                    Products
                  </SidebarItem>
                  <SidebarItem href="/orders">Orders</SidebarItem>
                </SidebarGroup>
              </SidebarContent>
            </Sidebar>

            <PageHeader
              title="Products"
              description="Manage store catalog"
              breadcrumb={
                <Breadcrumb>
                  <BreadcrumbList>
                    <BreadcrumbItem>
                      <BreadcrumbLink href="/">Home</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                      <BreadcrumbPage>Products</BreadcrumbPage>
                    </BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
              }
            />

            <StatCard label="Revenue" value="$12,400" change="+14%" trend="up" />

            <Card>
              <CardHeader>
                <CardTitle>Summary</CardTitle>
                <CardDescription>Store overview</CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-20">
                  <EmptyState title="No items" description="Create your first product." />
                </ScrollArea>
              </CardContent>
              <CardFooter>Footer</CardFooter>
            </Card>
          </div>,
        );
        await Promise.resolve();
      });

      expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Products", level: 1 })).toBeInTheDocument();
      expect(screen.getByText("$12,400")).toBeInTheDocument();
      expect(screen.getByText("No items")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
