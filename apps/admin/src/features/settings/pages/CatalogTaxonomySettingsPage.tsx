import { IconPlus as Plus, IconTag as Tag, IconTrash as Trash2 } from "@tabler/icons-react";
import { PermissionGate } from "@zay/admin-sdk";
import { Button, Card, Input, PageHeader } from "@zay/ui";
import { useState } from "react";
import {
  useCatalogTaxonomyMutations,
  useProductTypesAndTags,
} from "@/features/settings/hooks/useCatalogAndOperations";
import { useConfirm } from "@/shared/components/ConfirmProvider";

export function CatalogTaxonomySettingsPage() {
  const confirm = useConfirm();
  const [typeInput, setTypeInput] = useState("");
  const [tagInput, setTagInput] = useState("");
  const { typesQuery, tagsQuery } = useProductTypesAndTags();
  const { createType, deleteType, createTag, deleteTag } = useCatalogTaxonomyMutations();

  async function addType(e: React.FormEvent) {
    e.preventDefault();

    if (!typeInput.trim()) {
      return;
    }

    await createType.mutateAsync(typeInput.trim());
    setTypeInput("");
  }

  async function addTag(e: React.FormEvent) {
    e.preventDefault();

    if (!tagInput.trim()) {
      return;
    }

    await createTag.mutateAsync(tagInput.trim());
    setTagInput("");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product Types & Tags"
        description="Organize catalog products with reusable types and merchandising tags."
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Product Types</h2>
          <PermissionGate permission="products:write">
            <form onSubmit={addType} className="flex gap-2">
              <Input
                value={typeInput}
                onChange={(e) => setTypeInput(e.target.value)}
                placeholder="e.g. Apparel, Accessories"
              />
              <Button type="submit" size="sm" disabled={createType.isPending}>
                <Plus className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          </PermissionGate>
          <div className="flex flex-wrap gap-2">
            {(typesQuery.data?.product_types ?? []).map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{t.value}</span>
                <PermissionGate permission="products:write">
                  <button
                    type="button"
                    disabled={deleteType.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Product Type",
                        description: `Delete product type "${t.value}"?`,
                        confirmLabel: "Delete Type",
                        onConfirm: async () => {
                          await deleteType.mutateAsync(t.id);
                        },
                      });
                    }}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Product Tags</h2>
          <PermissionGate permission="products:write">
            <form onSubmit={addTag} className="flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="e.g. Organic, Bestseller"
              />
              <Button type="submit" size="sm" disabled={createTag.isPending}>
                <Tag className="h-3.5 w-3.5" />
                Add
              </Button>
            </form>
          </PermissionGate>
          <div className="flex flex-wrap gap-2">
            {(tagsQuery.data?.product_tags ?? []).map((t) => (
              <div
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-1.5 text-xs ring-1 ring-slate-200/70"
              >
                <span className="font-medium text-slate-800">{t.value}</span>
                <PermissionGate permission="products:write">
                  <button
                    type="button"
                    disabled={deleteTag.isPending}
                    onClick={() => {
                      void confirm({
                        title: "Delete Product Tag",
                        description: `Delete product tag "${t.value}"?`,
                        confirmLabel: "Delete Tag",
                        onConfirm: async () => {
                          await deleteTag.mutateAsync(t.id);
                        },
                      });
                    }}
                    className="cursor-pointer text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </PermissionGate>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
