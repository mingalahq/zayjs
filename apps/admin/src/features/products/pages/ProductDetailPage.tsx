import {
  IconCurrencyDollar as DollarSign,
  IconPhoto as ImageIcon,
  IconPencil as Pencil,
  IconPlus as Plus,
  IconTrash as Trash2,
  IconUpload as Upload,
} from "@tabler/icons-react";
import { useCanPermission } from "@/shared/rbac";
import type { ProductVariantDTO } from "@zay/types";
import { Button, Card, StatusBadge, useToast } from "@zay/ui";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { uploadAdminFile } from "@/shared/api/client";
import { AuditLogSection } from "@/shared/components/AuditLogSection";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import {
  NotFoundState,
  ProductDetailLoading,
  QueryErrorState,
} from "@/shared/components/QueryState";
import { ActionsMenu } from "@/shared/components/ActionsMenu";
import { ROUTES } from "@/shared/constants/routes";
import { useDisclosure } from "@/shared/hooks/useDisclosure";
import { formatMinorAmount, getErrorMessage } from "@/shared/lib/format";
import { extractVariantPrices } from "../api/products-api";
import {
  AddVariantDrawer,
  EditProductDrawer,
  VariantPricesDrawer,
} from "../components/ProductDetailDrawers";
import {
  useCategoriesList,
  useCollectionsList,
  useProductDetail,
  useProductDetailActions,
} from "../hooks/useProducts";
import { resolveCategoryNames } from "../lib/product-mappers";

type ProductDetailOverlay =
  | { type: "edit" }
  | { type: "add-variant" }
  | { type: "variant-prices"; variant: ProductVariantDTO };

function resolveThumbnailUploadLabel(uploading: boolean, hasThumbnail: boolean): string {
  if (uploading) {
    return "Uploading...";
  }

  return hasThumbnail ? "Replace Image" : "Upload Image";
}

function ProductThumbnailSection({
  canWrite,
  isBusy,
  thumbnail,
  title,
  failedSrc,
  uploadLabel,
  onError,
  onSelectFile,
}: {
  canWrite: boolean;
  isBusy: boolean;
  thumbnail: string | null | undefined;
  title: string;
  failedSrc: string | null;
  uploadLabel: string;
  onError: (src: string | null) => void;
  onSelectFile: (file: File | undefined) => void;
}) {
  const showImage = Boolean(thumbnail && failedSrc !== thumbnail);

  return (
    <div className="min-w-0 space-y-3">
      <h3 className="text-xs font-medium text-slate-500">Thumbnail</h3>
      <div className="flex flex-col items-start gap-3">
        {showImage ? (
          <div className="h-40 w-40 shrink-0 overflow-hidden rounded-xl border border-slate-100">
            <img
              src={thumbnail ?? ""}
              alt={title}
              onError={() => onError(thumbnail ?? null)}
              className="h-full w-full object-cover"
            />
          </div>
        ) : (
          <div className="flex h-40 w-40 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-400">
            <ImageIcon className="h-5 w-5" />
            <span>{thumbnail ? "Image unavailable" : "No image"}</span>
          </div>
        )}
        {canWrite && (
          <label
            className={`inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-200 ${
              isBusy ? "pointer-events-none opacity-60" : "cursor-pointer"
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            {uploadLabel}
            <input
              type="file"
              accept="image/*"
              disabled={isBusy}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                onSelectFile(file);
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}

function ProductVariantsCard({
  canWrite,
  variants,
  onAddVariant,
  onEditPrices,
}: {
  canWrite: boolean;
  variants: ProductVariantDTO[];
  onAddVariant: () => void;
  onEditPrices: (variant: ProductVariantDTO) => void;
}) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
        <h2 className="text-sm font-semibold text-slate-900">
          Variants &amp; Multi-Currency Pricing ({variants.length})
        </h2>
        <Button size="sm" variant="secondary" disabled={!canWrite} onClick={onAddVariant}>
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      </div>

      {variants.length === 0 ? (
        <p className="text-xs text-slate-400">No variants have been added.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {variants.map((variant) => {
            const basePrices = extractVariantPrices(variant).filter((price) => !price.priceListId);
            const priceLabel =
              basePrices.length > 0
                ? basePrices
                    .map((price) => formatMinorAmount(price.amount, price.currencyCode))
                    .join(" · ")
                : formatMinorAmount(variant.calculatedPrice?.calculatedAmount);

            return (
              <div
                key={variant.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3.5"
              >
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-slate-900">{variant.title}</p>
                  <p className="break-all text-xs text-slate-400">
                    {variant.sku ? `SKU: ${variant.sku}` : "No SKU"} · {variant.id}
                  </p>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-xs font-medium tabular-nums text-slate-700">
                    {priceLabel}
                  </span>
                  {canWrite && (
                    <ActionsMenu
                      ariaLabel={`Actions for variant ${variant.title}`}
                      groups={[
                        [
                          {
                            label: "Edit Prices",
                            icon: <DollarSign className="h-3.5 w-3.5" />,
                            onSelect: () => onEditPrices(variant),
                          },
                        ],
                      ]}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function ProductInventoryCard({
  canReadInventory,
  variants,
}: {
  canReadInventory: boolean;
  variants: ProductVariantDTO[];
}) {
  return (
    <Card className="space-y-4">
      <h2 className="text-sm font-semibold text-slate-900">Inventory</h2>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-800">Inventory information</p>
          <p className="text-xs text-slate-500">Stock availability and location details</p>
        </div>
        {canReadInventory && (
          <Link
            to={ROUTES.inventory}
            className="text-sm font-medium text-indigo-700 hover:text-indigo-800"
          >
            View inventory
          </Link>
        )}
      </div>
      {variants.length > 0 && (
        <div className="divide-y divide-slate-100">
          {variants.map((variant) => (
            <div
              key={variant.id}
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-slate-900">{variant.title}</p>
                <p className="break-all text-xs text-slate-400">
                  {variant.sku ? `SKU: ${variant.sku}` : "No SKU"}
                </p>
              </div>
              <p className="text-xs text-slate-600">
                {variant.manageInventory ? "Inventory tracked" : "Not tracked"}
                {variant.allowBackorder ? " · Backorders allowed" : ""}
              </p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const confirm = useConfirm();
  const canWrite = useCanPermission("products:write");
  const canReadInventory = useCanPermission("inventory:read");
  const overlay = useDisclosure<ProductDetailOverlay>();

  const [uploadingThumbnail, setUploadingThumbnail] = useState(false);
  const [failedThumbnailSrc, setFailedThumbnailSrc] = useState<string | null>(null);

  const activeOverlay = overlay.data;
  const isEditOpen = activeOverlay?.type === "edit";
  const isVariantOpen = activeOverlay?.type === "add-variant";
  const priceVariant = activeOverlay?.type === "variant-prices" ? activeOverlay.variant : null;

  const { data, isLoading, error, refetch } = useProductDetail(id);
  const { data: collectionsData } = useCollectionsList({ limit: 100 });
  const { data: categoriesData } = useCategoriesList({ limit: 100 });
  const { updateMutation, deleteMutation, addVariantMutation, replacePricesMutation } =
    useProductDetailActions(id ?? "");

  const product = data?.product;

  const handleQuickThumbnailUpload = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    setUploadingThumbnail(true);

    try {
      const uploaded = await uploadAdminFile(file, "products");
      await updateMutation.mutateAsync({ thumbnail: uploaded.url });
    } catch (err) {
      toast.error("Unable to upload image.", { description: getErrorMessage(err) });
    } finally {
      setUploadingThumbnail(false);
    }
  };

  if (isLoading) {
    return <ProductDetailLoading />;
  }

  if (error) {
    return <QueryErrorState error={error} onRetry={() => void refetch()} />;
  }

  if (!product) {
    return <NotFoundState label="Product not found." />;
  }

  const salesChannels = product.salesChannels ?? [];
  const collectionName = product.collectionId
    ? (collectionsData?.collections.find((collection) => collection.id === product.collectionId)
        ?.title ?? null)
    : null;
  const categoryNames = resolveCategoryNames(
    product.categoryIds,
    categoriesData?.product_categories ?? [],
  );
  const thumbnailUploadLabel = resolveThumbnailUploadLabel(
    uploadingThumbnail,
    Boolean(product.thumbnail),
  );

  const handleDelete = () => {
    if (!product) {
      return;
    }

    void confirm({
      title: "Delete Product",
      description: `Delete "${product.title}" and all its variants? This cannot be undone.`,
      confirmLabel: "Delete",
      onConfirm: async () => {
        await deleteMutation.mutateAsync();
        navigate(ROUTES.products);
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <h1 className="break-words text-2xl font-semibold text-slate-900">{product.title}</h1>
            <StatusBadge status={product.status} />
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
            <span className="break-all font-mono">{product.id}</span>
            <span className="hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="break-all">/{product.handle}</span>
          </p>
        </div>

        {canWrite && (
          <ActionsMenu
            ariaLabel={`Actions for ${product.title}`}
            groups={[
              [
                {
                  label: "Edit",
                  icon: <Pencil className="h-3.5 w-3.5" />,
                  onSelect: () => overlay.open({ type: "edit" }),
                },
              ],
              [
                {
                  disabled: deleteMutation.isPending,
                  destructive: true,
                  label: "Delete",
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  onSelect: handleDelete,
                },
              ],
            ]}
          />
        )}
      </div>

      <div className="space-y-6">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">General Information</h2>
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_2fr]">
            <ProductThumbnailSection
              thumbnail={product.thumbnail}
              title={product.title}
              failedSrc={failedThumbnailSrc}
              onError={setFailedThumbnailSrc}
              canWrite={canWrite}
              isBusy={uploadingThumbnail || updateMutation.isPending}
              uploadLabel={thumbnailUploadLabel}
              onSelectFile={(file) => void handleQuickThumbnailUpload(file)}
            />

            <div className="min-w-0 space-y-4">
              <div className="min-w-0 space-y-1">
                <h3 className="text-xs font-medium text-slate-500">Title</h3>
                <p className="break-words text-sm text-slate-900">{product.title}</p>
              </div>
              {product.subtitle && (
                <div className="min-w-0 space-y-1">
                  <h3 className="text-xs font-medium text-slate-500">Subtitle</h3>
                  <p className="break-words text-sm text-slate-700">{product.subtitle}</p>
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <h3 className="text-xs font-medium text-slate-500">Description</h3>
                <p className="whitespace-pre-wrap break-words text-sm text-slate-700">
                  {product.description ?? "No description provided."}
                </p>
              </div>
            </div>
          </div>
        </Card>

        <ProductVariantsCard
          canWrite={canWrite}
          variants={product.variants}
          onAddVariant={() => overlay.open({ type: "add-variant" })}
          onEditPrices={(variant) => overlay.open({ type: "variant-prices", variant })}
        />

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Organization</h2>
          <dl className="space-y-2.5 text-xs">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="text-slate-500">Collection</dt>
              <dd className="text-right text-slate-800">{collectionName ?? "—"}</dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="text-slate-500">Categories</dt>
              <dd className="text-right text-slate-800">
                {categoryNames.length > 0 ? categoryNames.join(", ") : "—"}
              </dd>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <dt className="text-slate-500">Sales Channels</dt>
              <dd className="text-right text-slate-800">
                {salesChannels.length > 0 ? salesChannels.map((sc) => sc.name).join(", ") : "—"}
              </dd>
            </div>
          </dl>
        </Card>

        <ProductInventoryCard canReadInventory={canReadInventory} variants={product.variants} />

        <AuditLogSection
          resourceType="product"
          resourceId={product.id}
          title="Change History"
          emptyMessage="No variant price changes recorded for this product yet."
        />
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
