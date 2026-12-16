"use client";

import type { ProductCategoryDTO, ProductCollectionDTO, ProductDTO } from "@zay/types";
import { Button, EmptyState } from "@zay/ui";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PRODUCTS_PAGE_SIZE } from "@/shared/constants/pagination";
import { ProductCard } from "./ProductCard";

export function CatalogSection({
  products,
  collections,
  categories,
  activeCurrency,
  activeRegionId,
  offline,
}: {
  products: ProductDTO[];
  collections: ProductCollectionDTO[];
  categories: ProductCategoryDTO[];
  activeCurrency: string;
  activeRegionId?: string;
  offline: boolean;
}) {
  const [query, setQuery] = useState("");
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState(PRODUCTS_PAGE_SIZE);

  useEffect(() => {
    void query;
    void selectedCollectionId;
    setVisibleCount(PRODUCTS_PAGE_SIZE);
  }, [query, selectedCollectionId]);

  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCollectionId !== "all" && p.collectionId !== selectedCollectionId) {
        return false;
      }

      if (!needle) {
        return true;
      }

      const haystack =
        `${p.title} ${p.subtitle ?? ""} ${p.description ?? ""} ${p.handle}`.toLowerCase();

      return haystack.includes(needle);
    });
  }, [products, query, selectedCollectionId]);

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

    if (filteredProducts.length === 0) {
      const hasActiveFilter = Boolean(query) || selectedCollectionId !== "all";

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

    const visibleProducts = filteredProducts.slice(0, visibleCount);
    const hasMore = visibleCount < filteredProducts.length;

    return (
      <div className="space-y-8">
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-10 lg:grid-cols-3">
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
              onClick={() => setVisibleCount((prev) => prev + PRODUCTS_PAGE_SIZE)}
            >
              Load more
            </Button>
            <p className="text-xs tabular-nums text-neutral-500">
              Showing {visibleProducts.length} of {filteredProducts.length} products
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <section id="catalog" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-4 border-b border-neutral-200/70 pb-5 sm:flex-row sm:items-end sm:justify-between sm:gap-5 sm:pb-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl">
            Latest arrivals
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"}{" "}
            available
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
