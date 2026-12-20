"use client";

import { IconSearch as Search, IconX as X } from "@tabler/icons-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { ProductCategoryDTO, ProductCollectionDTO, ProductDTO } from "@zay/types";
import { Button, EmptyState, Skeleton } from "@zay/ui";
import { useEffect, useState } from "react";
import { QueryErrorState } from "@/shared/components/QueryErrorState";
import { PRODUCTS_PAGE_SIZE } from "@/shared/constants/pagination";
import { catalogApi } from "../api/catalog.api";
import { ProductCard } from "./ProductCard";

export function CatalogSection({
  products: initialProducts,
  initialCount,
  collections,
  categories,
  activeCurrency,
  activeRegionId,
  offline,
}: {
  products: ProductDTO[];
  initialCount?: number;
  collections: ProductCollectionDTO[];
  categories: ProductCategoryDTO[];
  activeCurrency: string;
  activeRegionId?: string;
  offline: boolean;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>("all");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const isDefaultView = !debouncedQuery && selectedCollectionId === "all";
  const ssrCount = initialCount ?? initialProducts.length;

  const productsQuery = useInfiniteQuery({
    queryKey: [
      "store",
      "products",
      {
        currencyCode: activeCurrency,
        q: debouncedQuery || undefined,
        collectionId: selectedCollectionId === "all" ? undefined : selectedCollectionId,
      },
    ],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const res = await catalogApi.fetchProducts(activeCurrency, undefined, {
        limit: PRODUCTS_PAGE_SIZE,
        offset: pageParam,
        q: debouncedQuery || undefined,
        collectionId: selectedCollectionId === "all" ? undefined : selectedCollectionId,
      });

      return { products: res.products, count: res.count };
    },
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.products.length, 0);
      return loaded < lastPage.count ? loaded : undefined;
    },
    initialData: isDefaultView
      ? {
          pages: [{ products: initialProducts, count: ssrCount }],
          pageParams: [0],
        }
      : undefined,
    enabled: !offline,
  });

  const visibleProducts = productsQuery.data?.pages.flatMap((page) => page.products) ?? [];
  const totalCount = productsQuery.data?.pages[0]?.count ?? visibleProducts.length;
  const hasMore = Boolean(productsQuery.hasNextPage);
  const activeFilters = collections.length > 0;

  function renderCatalogContent() {
    if (offline) {
      return (
        <div className="rounded-2xl bg-neutral-50 py-6">
          <EmptyState
            title="Storefront is temporarily unavailable"
            description="Start the store server to load products."
          />
        </div>
      );
    }

    if (productsQuery.isLoading) {
      return (
        <div className="grid grid-cols-2 gap-x-2 gap-y-4 sm:gap-x-6 sm:gap-y-10 lg:grid-cols-3">
          {["sk-1", "sk-2", "sk-3", "sk-4", "sk-5", "sk-6"].map((key) => (
            <div key={key} className="space-y-3">
              <Skeleton className="aspect-square w-full rounded-2xl" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      );
    }

    if (productsQuery.isError) {
      return (
        <QueryErrorState
          title="Unable to load products"
          error={productsQuery.error}
          onRetry={() => void productsQuery.refetch()}
        />
      );
    }

    if (visibleProducts.length === 0) {
      const hasActiveFilter = Boolean(debouncedQuery) || selectedCollectionId !== "all";

      return (
        <div className="rounded-2xl bg-neutral-50 py-6">
          <EmptyState
            title={hasActiveFilter ? "No matching products" : "No published products yet"}
            description={
              hasActiveFilter
                ? "Try clearing your search or collection filter."
                : "Publish a product in Admin to display."
            }
          />
        </div>
      );
    }

    return (
      <div className="space-y-8">
        <div className="grid grid-cols-2 gap-x-2 gap-y-4 sm:gap-x-6 sm:gap-y-10 lg:grid-cols-3">
          {visibleProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              activeCurrency={activeCurrency}
              activeRegionId={activeRegionId}
            />
          ))}
        </div>

        {hasMore && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={productsQuery.isFetchingNextPage}
              onClick={() => void productsQuery.fetchNextPage()}
            >
              {productsQuery.isFetchingNextPage ? "Loading..." : "Load more"}
            </Button>
            <p className="text-xs tabular-nums text-neutral-500">
              Showing {visibleProducts.length} of {totalCount} products
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      id="catalog"
      aria-labelledby="catalog-heading"
      className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10"
    >
      <div className="flex flex-col gap-4 border-b border-neutral-200/70 pb-5 sm:flex-row sm:items-end sm:justify-between sm:gap-5 sm:pb-6">
        <div>
          <h1
            id="catalog-heading"
            className="text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl"
          >
            Latest arrivals
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {totalCount} {totalCount === 1 ? "product" : "products"} available
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
            <label htmlFor="catalog-search" className="sr-only">
              Search products
            </label>
            <input
              id="catalog-search"
              name="search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products..."
              className="w-full rounded-full border border-neutral-200 bg-neutral-50/70 py-2 pr-8 pl-9 text-xs text-neutral-900 placeholder:text-neutral-400 outline-none transition focus:border-neutral-900 focus:bg-white"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-neutral-400 hover:text-neutral-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {(activeFilters || categories.length > 0) && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={selectedCollectionId === "all"}
            onClick={() => setSelectedCollectionId("all")}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              selectedCollectionId === "all"
                ? "bg-neutral-950 text-white"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950"
            }`}
          >
            All
          </button>
          {collections.map((col) => {
            const active = selectedCollectionId === col.id;
            return (
              <button
                key={col.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCollectionId(col.id)}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-neutral-950 text-white"
                    : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-950"
                }`}
              >
                {col.title}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-8">{renderCatalogContent()}</div>
    </section>
  );
}
