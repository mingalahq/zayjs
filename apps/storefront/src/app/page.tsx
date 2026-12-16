import { catalogApi } from "@/features/catalog/api/catalog.api";
import { CatalogSection } from "@/features/catalog/components/CatalogSection";
import { PRODUCTS_PAGE_SIZE } from "@/shared/constants/pagination";
import { resolveStoreContext } from "@/shared/lib/region";

export const dynamic = "force-dynamic";

export default async function StorefrontHomePage() {
  const ctx = await resolveStoreContext();

  const [{ products, count, offline }, collections, categories] = await Promise.all([
    catalogApi.fetchProducts(ctx.activeCurrency, undefined, {
      limit: PRODUCTS_PAGE_SIZE,
      offset: 0,
    }),
    catalogApi.fetchCollections(),
    catalogApi.fetchCategories(),
  ]);

  return (
    <main>
      <CatalogSection
        products={products}
        initialCount={count}
        collections={collections}
        categories={categories}
        activeCurrency={ctx.activeCurrency}
        activeRegionId={ctx.activeRegion?.id}
        offline={offline}
      />
    </main>
  );
}
