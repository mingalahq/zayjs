import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { catalogApi } from "@/features/catalog/api/catalog.api";
import { ProductDetailView } from "@/features/catalog/components/ProductDetailView";
import { resolveStoreContext } from "@/shared/lib/region";

export const dynamic = "force-dynamic";

const getProductForRequest = cache((id: string, currencyCode: string) =>
  catalogApi.fetchProduct(id, currencyCode),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const [{ id }, ctx] = await Promise.all([params, resolveStoreContext()]);
  const product = await getProductForRequest(id, ctx.activeCurrency).catch(() => null);

  if (!product) {
    return { title: "Product not found" };
  }

  const description = product.subtitle ?? product.description ?? undefined;

  return {
    title: product.title,
    description,
    openGraph: {
      title: product.title,
      description,
      images: product.thumbnail ? [product.thumbnail] : undefined,
    },
  };
}

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, ctx] = await Promise.all([params, resolveStoreContext()]);

  const product = await getProductForRequest(id, ctx.activeCurrency);

  if (!product) {
    notFound();
  }

  return (
    <ProductDetailView
      product={product}
      activeCurrency={ctx.activeCurrency}
      activeRegionId={ctx.activeRegion?.id}
    />
  );
}
