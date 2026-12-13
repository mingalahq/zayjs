import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { ProductVariantDTO } from "@zay/types";
import { Badge, Button, Card, StatusBadge } from "@zay/ui";
import { ArrowLeft, DollarSign, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { formatMinorAmount } from "@/shared/lib/format";
import { extractVariantPrices } from "../api/products.api";
import {
  AddVariantDrawer,
  EditProductDrawer,
  VariantPricesDrawer,
} from "../components/ProductDetailDrawers";
import { useProductDetail, useProductDetailActions } from "../hooks/useProducts";

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const canWrite = useCanPermission("products:write");

  const [editOpen, setEditOpen] = useState(false);
  const [variantOpen, setVariantOpen] = useState(false);
  const [priceVariant, setPriceVariant] = useState<ProductVariantDTO | null>(null);

  const { data, isLoading, error, refetch } = useProductDetail(id);
  const { updateMutation, deleteMutation, addVariantMutation, replacePricesMutation } =
    useProductDetailActions(id ?? "");

  if (isLoading) {
    return <DetailLoadingSkeleton />;
  }

  if (error) {
    return <QueryErrorCard error={error} onRetry={() => void refetch()} />;
  }

  const product = data?.product;

  if (!product) {
    return (
      <NotFoundCard label="Product not found." backTo="/products" backLabel="Back to Products" />
    );
  }

  const salesChannels = product.salesChannels ?? [];

  async function handleDelete() {
    await deleteMutation.mutateAsync();
    navigate("/products");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/products"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Products
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-slate-900">{product.title}</h1>
            <StatusBadge status={product.status} />
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {product.id} · /{product.handle}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={!canWrite} onClick={() => setEditOpen(true)}>
            Edit Details
          </Button>
          <Button
            variant="danger"
            disabled={!canWrite || deleteMutation.isPending}
            onClick={() => void handleDelete()}
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <PluginSlot name="product.details.before" context={{ productId: product.id, product }} />

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">General Information</h2>
            {product.subtitle && (
              <p className="text-sm font-medium text-slate-700">{product.subtitle}</p>
            )}
            <p className="text-sm text-slate-600">
              {product.description ?? "No description provided."}
            </p>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Variants &amp; Multi-Currency Pricing ({product.variants.length})
              </h2>
              <Button
                size="sm"
                variant="secondary"
                disabled={!canWrite}
                onClick={() => setVariantOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Variant
              </Button>
            </div>

            <div className="divide-y divide-slate-100">
              {product.variants.map((v) => {
                const basePrices = extractVariantPrices(v).filter((p) => !p.priceListId);
                return (
                  <div
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{v.title}</p>
                      <p className="text-xs text-slate-400">
                        {v.sku ? `SKU: ${v.sku}` : "No SKU"} · {v.id}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {basePrices.length > 0 ? (
                        basePrices.map((p) => (
                          <Badge key={p.id} variant="neutral">
                            {formatMinorAmount(p.amount, p.currencyCode)}
                          </Badge>
                        ))
                      ) : (
                        <Badge variant="neutral">
                          {formatMinorAmount(v.calculatedPrice?.calculatedAmount)}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!canWrite}
                        onClick={() => setPriceVariant(v)}
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        Edit Prices
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <PluginSlot name="product.details.after" context={{ productId: product.id, product }} />
        </div>

        <div className="space-y-6">
          <PluginSlot
            name="product.details.side.before"
            context={{ productId: product.id, product }}
          />

          {product.thumbnail && (
            <Card className="overflow-hidden p-3">
              <img
                src={product.thumbnail}
                alt={product.title}
                className="h-48 w-full rounded-xl object-cover"
              />
            </Card>
          )}

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Sales Channels</h2>
            <div className="flex flex-wrap gap-1.5">
              {salesChannels.length === 0 ? (
                <p className="text-xs text-slate-400">Not linked to any sales channel.</p>
              ) : (
                salesChannels.map((sc) => (
                  <Badge key={sc.id} variant="accent">
                    {sc.name}
                  </Badge>
                ))
              )}
            </div>
          </Card>

          <PluginSlot
            name="product.details.side.after"
            context={{ productId: product.id, product }}
          />
        </div>
      </div>

      <EditProductDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        product={product}
        isPending={updateMutation.isPending}
        onSave={async (payload) => {
          await updateMutation.mutateAsync(payload);
        }}
      />

      <AddVariantDrawer
        open={variantOpen}
        onClose={() => setVariantOpen(false)}
        isPending={addVariantMutation.isPending}
        onCreate={async (payload) => {
          await addVariantMutation.mutateAsync(payload);
        }}
      />

      <VariantPricesDrawer
        variant={priceVariant}
        onClose={() => setPriceVariant(null)}
        isPending={replacePricesMutation.isPending}
        onSavePrices={async (variantId, prices) => {
          await replacePricesMutation.mutateAsync({ variantId, prices });
        }}
      />
    </div>
  );
}
