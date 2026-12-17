import {
  IconArrowLeft as ArrowLeft,
  IconCurrencyDollar as DollarSign,
  IconPhoto as ImageIcon,
  IconPlus as Plus,
  IconTrash as Trash2,
  IconUpload as Upload,
} from "@tabler/icons-react";
import { PluginSlot, useCanPermission } from "@zay/admin-sdk";
import type { ProductVariantDTO } from "@zay/types";
import { Badge, Button, Card, StatusBadge, useToast } from "@zay/ui";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { uploadAdminFile } from "@/shared/api/client";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import {
  DetailLoadingSkeleton,
  NotFoundCard,
  QueryErrorCard,
} from "@/shared/components/QueryState";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatMinorAmount, getErrorMessage } from "@/shared/lib/format";
import { extractVariantPrices } from "../api/products.api";
import {
  AddVariantDrawer,
  EditProductDrawer,
  VariantPricesDrawer,
} from "../components/ProductDetailDrawers";
import { useProductDetail, useProductDetailActions } from "../hooks/useProducts";

type ProductDetailOverlay =
  | { type: "edit" }
  | { type: "add-variant" }
  | { type: "variant-prices"; variant: ProductVariantDTO };

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const confirm = useConfirm();
  const canWrite = useCanPermission("products:write");
  const overlay = useDisclosure<ProductDetailOverlay>();
  const [uploadingThumbnail, setUploadingThumbnail] = useState(false);

  const activeOverlay = overlay.data;
  const isEditOpen = activeOverlay?.type === "edit";
  const isVariantOpen = activeOverlay?.type === "add-variant";
  const priceVariant = activeOverlay?.type === "variant-prices" ? activeOverlay.variant : null;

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

  let thumbnailUploadLabel = "Upload";

  if (uploadingThumbnail) {
    thumbnailUploadLabel = "Uploading...";
  } else if (product.thumbnail) {
    thumbnailUploadLabel = "Replace";
  }

  function handleDelete() {
    if (!product) {
      return;
    }

    void confirm({
      title: "Delete Product",
      description: `Delete "${product.title}" and all its variants? This cannot be undone.`,
      confirmLabel: "Delete Product",
      onConfirm: async () => {
        await deleteMutation.mutateAsync();
        navigate("/products");
      },
    });
  }

  async function handleQuickThumbnailUpload(file: File | undefined) {
    if (!file) {
      return;
    }

    setUploadingThumbnail(true);

    try {
      const uploaded = await uploadAdminFile(file, "products");

      await updateMutation.mutateAsync({ thumbnail: uploaded.url });
    } catch (err) {
      toast.error("Unable to upload image.", {
        description: getErrorMessage(err),
      });
    } finally {
      setUploadingThumbnail(false);
    }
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
          <Button
            variant="secondary"
            disabled={!canWrite}
            onClick={() => overlay.open({ type: "edit" })}
          >
            Edit Details
          </Button>
          <Button
            variant="danger"
            disabled={!canWrite || deleteMutation.isPending}
            onClick={handleDelete}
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
                onClick={() => overlay.open({ type: "add-variant" })}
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
                        onClick={() => overlay.open({ type: "variant-prices", variant: v })}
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

          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Thumbnail</h2>
              {canWrite && (
                <label
                  className={`inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-200 ${
                    uploadingThumbnail || updateMutation.isPending
                      ? "pointer-events-none opacity-60"
                      : "cursor-pointer"
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {thumbnailUploadLabel}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingThumbnail || updateMutation.isPending}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      void handleQuickThumbnailUpload(file);
                    }}
                  />
                </label>
              )}
            </div>

            {product.thumbnail ? (
              <div className="relative overflow-hidden rounded-xl border border-slate-100">
                <img
                  src={product.thumbnail}
                  alt={product.title}
                  className="h-48 w-full object-cover"
                />
              </div>
            ) : (
              <div className="flex h-36 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-400">
                <ImageIcon className="h-5 w-5" />
                <span>No product image yet</span>
              </div>
            )}
          </Card>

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
        open={isEditOpen}
        onClose={overlay.close}
        product={product}
        isPending={updateMutation.isPending}
        onSave={async (payload) => {
          await updateMutation.mutateAsync(payload);
        }}
      />

      <AddVariantDrawer
        open={isVariantOpen}
        onClose={overlay.close}
        isPending={addVariantMutation.isPending}
        onCreate={async (payload) => {
          await addVariantMutation.mutateAsync(payload);
        }}
      />

      <VariantPricesDrawer
        variant={priceVariant}
        onClose={overlay.close}
        isPending={replacePricesMutation.isPending}
        onSavePrices={async (variantId, prices) => {
          await replacePricesMutation.mutateAsync({ variantId, prices });
        }}
      />
    </div>
  );
}
